// Incremental reader for one Codex thread. As with Claude's transcripts it understands the few
// record shapes it needs and ignores everything else.

import { clip, count, isObject, num, obj, oneLine, parseObject, parseTime, str, type Json } from '../json.ts';
import { JsonlTail } from '../jsonl.ts';
import { localized, mapWording, type Wording } from '../language.ts';
import type { CallUsage } from '../pricing.ts';
import { emptyUsage, type ToolActivity, type UsageSummary } from '../types.ts';
import { plainUsage, promptTokens, UsageLedger } from '../usage.ts';
import type { LimitBook } from './limits.ts';

/**
 * Records that carry nothing this reader uses, told apart by their first characters and skipped
 * without parsing: snapshots of the whole context, encrypted reasoning, command output.
 */
const SKIP = /^\{"timestamp":"[^"]*",(?:"ordinal":\d+,)?"type":"(?:world_state"|compacted"|response_item","payload":\{"type":"(?:message|reasoning|compaction|additional_tools)"|event_msg","payload":\{"type":"item_completed","thread_id":"[^"]*","turn_id":"[^"]*","item":\{"type":"(?!UserMessage|AgentMessage))/;

/** The tool with which Codex stops and asks; the turn goes on once it is answered. */
const ASK_TOOL = 'request_user_input';

function toUsage(raw: unknown): CallUsage {
  const u = obj(raw);
  const cacheRead = count(u.cached_input_tokens);
  const cacheWrite = count(u.cache_write_input_tokens);
  // `input_tokens` is the whole prompt, cached part included; `output_tokens` includes reasoning.
  return plainUsage({ input: Math.max(0, count(u.input_tokens) - cacheRead - cacheWrite), output: count(u.output_tokens), cacheRead, cacheWrite });
}

/** What the person typed, without what the app wraps around it. */
export function promptText(raw: string): Wording {
  const text = raw.trim();
  // Attachments and editor context come first, then the request under its own heading.
  const request = /^## My request(?: for Codex)?:[ \t]*$/m.exec(text);
  if (request) return text.slice(request.index + request[0].length).trim();
  const reply = /^<send_user_message_question_reply>([\s\S]*)<\/send_user_message_question_reply>\s*$/.exec(text);
  if (reply?.[1]) {
    try {
      const parsed: unknown = JSON.parse(reply[1]);
      const answers = (Array.isArray(parsed) ? parsed : []).map(entry => str(obj(entry).answer)).filter(Boolean);
      const given = answers.join('; ');
      if (given) return localized(`Trả lời: ${given}`, `Answer: ${given}`);
    } catch {
      // Not the shape we know: show it as it is.
    }
  }
  return text;
}

const QUOTED = String.raw`(["'\`])((?:\\[\s\S]|(?!\1)[^\\])+)\1`;
const COMMAND_IN_SCRIPT = new RegExp(String.raw`\bcmd\s*:\s*${QUOTED}`);
const FIRST_ARGUMENT = new RegExp(String.raw`\(\s*${QUOTED}\s*[,)]`, 'g');

const unescape = (text: string): string => text.replace(/\\([nrt])/g, ' ').replace(/\\([\s\S])/g, '$1');

/** A short human hint for what a tool call is doing. */
export function codexToolHint(input: string): Wording | null {
  const patched = [...input.matchAll(/^\*\*\* (?:Add|Update|Delete) File: (.+)$/gm)].map(m => m[1]?.trim().split(/[\\/]/).pop());
  if (patched.length > 0) {
    const others = patched.length - 1;
    const hint = localized(`sửa ${patched[0]}${others ? ` và ${others} file khác` : ''}`, `editing ${patched[0]}${others ? ` and ${others} more file${others > 1 ? 's' : ''}` : ''}`);
    return mapWording(hint, text => oneLine(text, 90));
  }

  const args = input.trimStart().startsWith('{') ? parseObject(input) : null;
  if (args) {
    const command = args.cmd ?? args.command;
    // An argument list usually is [shell, flag, command]: the last part is the one that says something.
    const text = Array.isArray(command) ? str(command.at(-1)) : str(command);
    const question = Array.isArray(args.questions) ? obj(args.questions[0]) : {};
    const hint = text ?? str(args.query) ?? str(args.path) ?? str(question.question) ?? str(question.title);
    return hint ? oneLine(hint, 90) : null;
  }

  // Code mode: the input is a script that calls tools. Its command, or else the last quoted text
  // that reads like one, or like a path: that is what a helper defined earlier is called with.
  const command = COMMAND_IN_SCRIPT.exec(input)?.[2] ?? [...input.matchAll(FIRST_ARGUMENT)].map(m => m[2] ?? '').findLast(text => /\S\s+\S|[\\/]/.test(text));
  if (command) return oneLine(unescape(command), 90);
  const tools = new Set([...input.matchAll(/\btools\.(\w+)/g)].map(m => m[1]));
  return tools.size > 0 ? oneLine([...tools].join(', '), 90) : null;
}

/** Codex is only looking whether a command it started earlier has got any further. */
const isWaiting = (name: string, input: string): boolean => name === 'wait' || (/\btools\.write_stdin\(/.test(input) && /\bchars\s*:\s*(["'`])\1/.test(input) && !/\btools\.(?!write_stdin\b)\w/.test(input));

export interface RolloutState {
  /** A turn is under way, as far as the log says. */
  turnStartedAt: number | null;
  turnEndedAt: number | null;
  /** Asked without stopping the turn, and not answered yet. */
  openQuestion: { text: string; at: number | null } | null;
  model: string | null;
  contextTokens: number;
  contextWindow: number | null;
  prompts: number;
  toolCalls: number;
  pendingTools: Map<string, ToolActivity & { needsApproval: boolean }>;
  /** Whether requests for permission go to the person, and not to Codex's automatic reviewer. */
  asksPerson: boolean;
  lastPrompt: Wording | null;
  lastReply: Wording | null;
  lastReplyAt: number | null;
  lastActivityAt: number | null;
}

const freshState = (): RolloutState => ({
  turnStartedAt: null, turnEndedAt: null, openQuestion: null, model: null, contextTokens: 0, contextWindow: null, prompts: 0, toolCalls: 0,
  pendingTools: new Map(), asksPerson: false, lastPrompt: null, lastReply: null, lastReplyAt: null, lastActivityAt: null,
});

export class RolloutTail {
  state: RolloutState = freshState();
  private readonly source: JsonlTail;
  private readonly limits: LimitBook;
  private ledger = new UsageLedger();
  /** Running totals from `token_count`, for versions that do not yet log each response's usage. */
  private totals: UsageSummary = emptyUsage();
  private totalSeen = 0;
  /** What the last command was, to show while Codex merely waits for it to go on. */
  private lastHint: Wording | null = null;

  constructor(file: string, limits: LimitBook) {
    this.source = new JsonlTail(file, line => this.line(line), () => this.reset());
    this.limits = limits;
  }

  get file(): string {
    return this.source.file;
  }

  get usage(): UsageSummary {
    return this.ledger.summary.apiCalls > 0 ? this.ledger.summary : this.totals;
  }

  poll(): Promise<boolean> {
    return this.source.poll();
  }

  /** The question that has stopped the turn, if one has. */
  blockingQuestion(): ToolActivity | null {
    return [...this.state.pendingTools.values()].find(tool => tool.name === ASK_TOOL) ?? null;
  }

  private reset(): void {
    this.state = freshState();
    this.ledger = new UsageLedger();
    this.totals = emptyUsage();
    this.totalSeen = 0;
    this.lastHint = null;
  }

  private line(line: string): void {
    if (SKIP.test(line.slice(0, 400))) return;
    const record = parseObject(line);
    if (!record) return;
    const at = parseTime(record.timestamp);
    if (at !== null && at > (this.state.lastActivityAt ?? 0)) this.state.lastActivityAt = at;
    const payload = obj(record.payload);
    switch (record.type) {
      case 'turn_context':
        this.state.model = str(payload.model) ?? this.state.model;
        this.state.asksPerson = payload.approval_policy !== 'never' && (str(payload.approvals_reviewer) ?? 'user') === 'user';
        break;
      case 'token_usage_record':
        this.applyUsage(payload);
        break;
      case 'response_item':
        this.applyItem(payload, at);
        break;
      case 'event_msg':
        this.applyEvent(record, payload, at);
        break;
      default:
        break;
    }
  }

  private applyUsage(p: Json): void {
    const id = str(p.response_id);
    if (id) this.ledger.record(id, str(p.model), toUsage(p.usage));
  }

  private applyItem(p: Json, at: number | null): void {
    const s = this.state;
    const callId = str(p.call_id);
    const type = str(p.type) ?? '';
    if (type.endsWith('_output')) {
      if (callId) s.pendingTools.delete(callId);
      return;
    }
    if (!type.endsWith('_call')) return;
    const name = str(p.name) ?? type.replace(/_call$/, '');
    const input = str(p.arguments) ?? str(p.input) ?? JSON.stringify(p.action ?? {});
    const waits = isWaiting(name, input);
    const hint = waits ? this.lastHint : codexToolHint(input);
    if (!waits) {
      s.toolCalls++;
      this.lastHint = hint;
    }
    // A hosted tool, such as web search, is logged once it is done and has no call id.
    if (callId) s.pendingTools.set(callId, { name: waits ? 'exec' : name, hint, startedAt: at, needsApproval: input.includes('require_escalated') });
  }

  private applyEvent(record: Json, p: Json, at: number | null): void {
    const s = this.state;
    switch (p.type) {
      case 'task_started':
      case 'turn_started':
        s.turnStartedAt = at;
        s.pendingTools.clear();
        s.contextWindow = num(p.model_context_window) ?? s.contextWindow;
        break;
      case 'task_complete':
      case 'turn_complete':
      case 'turn_aborted': {
        s.turnStartedAt = null;
        s.turnEndedAt = at;
        s.pendingTools.clear();
        const error = str(obj(p.error).message);
        if (error) this.reply(localized(`Lỗi: ${error}`, `Error: ${error}`), at);
        break;
      }
      case 'token_count': {
        this.limits.note(record);
        const info = obj(p.info);
        if (!isObject(info.last_token_usage)) break;
        s.contextTokens = promptTokens(toUsage(info.last_token_usage));
        s.contextWindow = num(info.model_context_window) ?? s.contextWindow;
        const { input, output, cacheRead, cacheWrite5m, cacheWrite1h } = toUsage(info.total_token_usage);
        // The same totals can be reported again, for instance when only the limits have changed.
        const calls = this.totals.apiCalls + (input + output + cacheRead + cacheWrite5m > this.totalSeen ? 1 : 0);
        this.totalSeen = input + output + cacheRead + cacheWrite5m;
        this.totals = { tokens: { input, output, cacheRead, cacheWrite5m, cacheWrite1h }, apiCalls: calls, costUsd: 0, unpricedCalls: calls };
        break;
      }
      case 'user_message':
        this.prompt(str(p.message));
        break;
      case 'agent_message':
        this.reply(str(p.message), at);
        break;
      case 'item_completed': {
        const item = obj(p.item);
        const text = (Array.isArray(item.content) ? item.content : []).map(part => str(obj(part).text)).filter(Boolean).join('\n');
        if (item.type === 'UserMessage') this.prompt(text);
        else if (item.type === 'AgentMessage') {
          this.reply(text, at);
          const question = Array.isArray(item.questions) ? str(obj(item.questions[0]).title) : null;
          if (question) s.openQuestion = { text: oneLine(question, 200), at };
        }
        break;
      }
      default:
        break;
    }
  }

  private prompt(raw: string | null): void {
    this.state.prompts++;
    // Whatever the person writes next, the question is no longer waiting for them.
    this.state.openQuestion = null;
    const text = raw ? promptText(raw) : '';
    this.state.lastPrompt = text ? mapWording(text, t => clip(t, 600)) : localized('(chỉ có ảnh hoặc file đính kèm)', '(only an image or attached file)');
  }

  private reply(text: Wording | null, at: number | null): void {
    if (!text || (typeof text === 'string' && !text.trim())) return;
    this.state.lastReply = mapWording(text, t => clip(t, 1500));
    this.state.lastReplyAt = at;
  }
}
