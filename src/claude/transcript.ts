// Incremental reader for Claude Code transcript files (~/.claude/projects/<project>/<session>.jsonl).
//
// The entry format is internal to Claude Code and changes between releases, so this reader is
// deliberately narrow: it understands the few record shapes it needs and ignores everything else.

import { clip, count, isObject, type Json, oneLine, parseObject, parseTime, str } from '../json.ts';
import { JsonlTail } from '../jsonl.ts';
import type { CallUsage } from '../pricing.ts';
import type { ToolActivity } from '../types.ts';
import { promptTokens, UsageLedger } from '../usage.ts';

/** Bulky record types that carry nothing this reader uses; skipped without parsing. */
const SKIP_PREFIXES = ['{"type":"api-request', '{"type":"data-flow-records"', '{"type":"file-history'];

export function toCallUsage(u: Json): CallUsage {
  const written = count(u.cache_creation_input_tokens);
  const split = isObject(u.cache_creation) ? u.cache_creation : null;
  const write1h = split ? count(split.ephemeral_1h_input_tokens) : 0;
  let write5m = split ? count(split.ephemeral_5m_input_tokens) : 0;
  // No per-TTL split (or one that falls short of the total): count the rest at the default 5-minute TTL.
  if (write1h + write5m < written) write5m = written - write1h;
  const serverTools = isObject(u.server_tool_use) ? u.server_tool_use : null;
  return {
    input: count(u.input_tokens),
    output: count(u.output_tokens),
    cacheRead: count(u.cache_read_input_tokens),
    cacheWrite5m: write5m,
    cacheWrite1h: write1h,
    fast: u.speed === 'fast',
    geoUs: u.inference_geo === 'us',
    webSearches: serverTools ? count(serverTools.web_search_requests) : 0,
  };
}

/** A short human hint for what a tool call is doing, taken from the fields each tool is known to have. */
export function toolHint(name: string, input: unknown): string | null {
  if (!isObject(input)) return null;
  const text = (key: string): string | null => {
    const v = input[key];
    return typeof v === 'string' && v.trim() ? v : null;
  };
  let hint: string | null;
  switch (name) {
    case 'Bash':
    case 'PowerShell':
      hint = text('description') ?? text('command');
      break;
    case 'Read':
    case 'Edit':
    case 'Write':
    case 'NotebookEdit': {
      const file = text('file_path') ?? text('notebook_path');
      hint = file ? (file.split(/[\\/]/).pop() ?? file) : null;
      break;
    }
    case 'Glob':
    case 'Grep':
      hint = text('pattern');
      break;
    case 'WebSearch':
      hint = text('query');
      break;
    case 'WebFetch': {
      const url = text('url');
      try {
        hint = url ? new URL(url).hostname : null;
      } catch {
        hint = url;
      }
      break;
    }
    case 'Skill':
      hint = text('skill');
      break;
    default:
      hint = text('description') ?? text('prompt') ?? text('query');
  }
  return hint ? oneLine(hint, 90) : null;
}

/** A subagent or workflow that goes on by itself while the conversation continues, or rests. */
export interface BackgroundTask {
  /** When it was started, or last set to work again. */
  since: number;
  endedAt: number | null;
}

const NOTIFICATION = '<task-notification>';

export interface TranscriptState {
  /** Usage of the conversation this file belongs to. */
  usage: UsageLedger;
  /** Subagent messages stored inline in a main transcript (how older Claude Code versions wrote them). */
  inlineSidechain: UsageLedger;
  model: string | null;
  contextTokens: number;
  title: string | null;
  lastPrompt: string | null;
  lastReply: string | null;
  lastReplyAt: number | null;
  lastActivityAt: number | null;
  prompts: number;
  toolCalls: number;
  /** Tool calls that have started and not yet returned, keyed by tool_use id. */
  pendingTools: Map<string, ToolActivity>;
  /** By the id of the subagent, or of the workflow's task. */
  background: Map<string, BackgroundTask>;
  unparsedLines: number;
}

function freshState(): TranscriptState {
  return {
    usage: new UsageLedger(),
    inlineSidechain: new UsageLedger(),
    model: null,
    contextTokens: 0,
    title: null,
    lastPrompt: null,
    lastReply: null,
    lastReplyAt: null,
    lastActivityAt: null,
    prompts: 0,
    toolCalls: 0,
    pendingTools: new Map(),
    background: new Map(),
    unparsedLines: 0,
  };
}

export class TranscriptTail {
  state: TranscriptState = freshState();
  /** True for a subagent's own file, where every record is flagged as a sidechain. */
  private readonly ownsSidechain: boolean;
  private readonly source: JsonlTail;
  private seenToolIds = new Set<string>();
  private fallbackPrompt: string | null = null;

  constructor(file: string, options: { subagent?: boolean } = {}) {
    this.ownsSidechain = options.subagent === true;
    this.source = new JsonlTail(file, line => this.line(line), () => this.reset());
  }

  get file(): string {
    return this.source.file;
  }

  /** Reads whatever was appended since the last call. Resolves to true when new lines were applied. */
  poll(): Promise<boolean> {
    return this.source.poll();
  }

  /** The prompt to show: the transcript's own "last prompt" marker, else the last human message. */
  get lastPrompt(): string | null {
    return this.state.lastPrompt ?? this.fallbackPrompt;
  }

  activeTools(limit = 4): ToolActivity[] {
    return [...this.state.pendingTools.values()].sort((a, b) => (b.startedAt ?? 0) - (a.startedAt ?? 0)).slice(0, limit);
  }

  private reset(): void {
    this.state = freshState();
    this.seenToolIds = new Set();
    this.fallbackPrompt = null;
  }

  private line(line: string): void {
    for (const prefix of SKIP_PREFIXES) if (line.startsWith(prefix)) return;
    const record = parseObject(line);
    if (record) this.apply(record);
    else this.state.unparsedLines++;
  }

  private apply(r: Json): void {
    const s = this.state;
    switch (r.type) {
      case 'assistant':
        this.applyAssistant(r);
        break;
      case 'user':
        this.applyUser(r);
        break;
      case 'queue-operation':
        // Written the moment a background task ends, even if the session only hears of it later. The
        // same text comes again when it leaves the queue, which may be after the task was resumed.
        if (r.operation === 'enqueue' && typeof r.content === 'string') this.applyNotification(r.content, parseTime(r.timestamp));
        break;
      case 'last-prompt':
        if (typeof r.lastPrompt === 'string' && r.lastPrompt.trim()) s.lastPrompt = clip(r.lastPrompt, 600);
        break;
      case 'ai-title':
        if (typeof r.aiTitle === 'string' && r.aiTitle.trim()) s.title = oneLine(r.aiTitle, 120);
        break;
      default:
        break;
    }
  }

  private touch(r: Json): number | null {
    const at = parseTime(r.timestamp);
    if (at !== null && at > (this.state.lastActivityAt ?? 0)) this.state.lastActivityAt = at;
    return at;
  }

  private applyAssistant(r: Json): void {
    const s = this.state;
    const message = r.message;
    if (!isObject(message)) return;
    const at = this.touch(r);
    const inline = r.isSidechain === true && !this.ownsSidechain;
    const model = typeof message.model === 'string' ? message.model : null;

    if (isObject(message.usage) && typeof message.id === 'string' && model !== '<synthetic>') {
      const usage = toCallUsage(message.usage);
      (inline ? s.inlineSidechain : s.usage).record(message.id, model, usage);
      if (!inline) {
        s.model = model;
        s.contextTokens = promptTokens(usage);
      }
    }
    if (inline || !Array.isArray(message.content)) return;

    for (const block of message.content) {
      if (!isObject(block)) continue;
      if (block.type === 'tool_use' && typeof block.id === 'string' && typeof block.name === 'string') {
        if (this.seenToolIds.has(block.id)) continue;
        this.seenToolIds.add(block.id);
        s.toolCalls++;
        s.pendingTools.set(block.id, { name: block.name, hint: toolHint(block.name, block.input), startedAt: at });
      } else if (block.type === 'text' && typeof block.text === 'string' && block.text.trim()) {
        s.lastReply = clip(block.text, 1500);
        s.lastReplyAt = at;
      }
    }
    // The turn is over: nothing can still be running in the foreground.
    if (message.stop_reason === 'end_turn') s.pendingTools.clear();
  }

  /** What the result of a tool call says about background tasks. */
  private applyBackground(result: Json, at: number | null): void {
    const { background } = this.state;
    const launched = result.status === 'async_launched' ? (str(result.agentId) ?? (result.taskType === 'local_workflow' ? str(result.taskId) : null)) : null;
    const started = launched ?? str(result.resumedAgentId);
    if (started) background.set(started, { since: at ?? 0, endedAt: null });
    // The answer to TaskStop. A workflow that is stopped this way sends no notification.
    const stopped = background.get(str(result.task_id) ?? '');
    if (stopped) stopped.endedAt ??= at ?? 0;
  }

  /** Background commands and monitors send these too; only tasks known from their launch count here. */
  private applyNotification(text: string, at: number | null): void {
    if (!text.startsWith(NOTIFICATION)) return;
    // What follows is the task's own words, which could contain anything.
    const [head = ''] = text.split('<result>', 1);
    const task = this.state.background.get(/<task-id>([^<]+)<\/task-id>/.exec(head)?.[1] ?? '');
    if (!task) return;
    if (head.includes('<status>')) {
      task.endedAt ??= at ?? 0;
    } else if (task.endedAt !== null) {
      // "… is working again": another agent sent it a message after it had stopped.
      task.since = at ?? 0;
      task.endedAt = null;
    }
  }

  private applyUser(r: Json): void {
    const s = this.state;
    const at = this.touch(r);
    const message = r.message;
    if (!isObject(message)) return;
    const content = message.content;
    let hasToolResult = false;
    let text: string | null = typeof content === 'string' ? content : null;
    if (Array.isArray(content)) {
      for (const block of content) {
        if (!isObject(block)) continue;
        if (block.type === 'tool_result') {
          hasToolResult = true;
          if (typeof block.tool_use_id === 'string') s.pendingTools.delete(block.tool_use_id);
        } else if (block.type === 'text' && typeof block.text === 'string' && text === null) {
          text = block.text;
        }
      }
    }
    const inline = r.isSidechain === true && !this.ownsSidechain;
    if (!inline && isObject(r.toolUseResult)) this.applyBackground(r.toolUseResult, at);
    if (!inline && text !== null) this.applyNotification(text, at);
    if (inline || hasToolResult || r.isMeta === true || text === null || !text.trim()) return;
    // A message typed by the person (or sent by whatever drives the session) starts a new turn.
    s.prompts++;
    s.pendingTools.clear();
    this.fallbackPrompt = clip(text, 600);
  }
}
