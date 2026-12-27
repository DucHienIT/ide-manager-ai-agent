// Incremental reader for one Gemini conversation. A line is either a message, a correction of an
// earlier message (same id), a change of metadata, or a rewind.
//
// Gemini writes a message once it is complete and a tool call once it has finished. A tool that is
// running, or waiting for permission, leaves no trace: from the outside it looks like silence.

import { clip, count, isObject, obj, oneLine, parseObject, parseTime, str, type Json } from '../json.ts';
import { JsonlTail } from '../jsonl.ts';
import { localized, mapWording } from '../language.ts';
import type { UsageSummary } from '../types.ts';
import { plainUsage, promptTokens, UsageLedger } from '../usage.ts';

type Role = 'person' | 'tool-result' | 'model' | 'stop';

interface Message {
  role: Role;
  at: number | null;
  text: string;
  model: string | null;
  /** Prompt size of the response, 0 when not reported. */
  promptTokens: number;
  /** Finished tool calls recorded with this message. */
  tools: number;
  cancelled: boolean;
  /** Asked for a tool that has no result yet. */
  callsTool: boolean;
}

function partsText(content: unknown): string {
  if (typeof content === 'string') return content;
  return (Array.isArray(content) ? content : [content]).map(part => (typeof part === 'string' ? part : (str(obj(part).text) ?? ''))).join('');
}

const hasPart = (content: unknown, key: string): boolean => Array.isArray(content) && content.some(part => isObject(part) && key in part);

/** Text that Gemini itself does not count as a request: set-up context, hook output, slash commands. */
function isIgnored(text: string): boolean {
  return text.length === 0 || /^(?:\/|\?|<session_context>|<hook_context>)/.test(text);
}

function readMessage(r: Json): Message | null {
  const text = partsText(r.displayContent ?? r.content).trim();
  const base = { at: parseTime(r.timestamp), text, model: str(r.model), promptTokens: 0, tools: 0, cancelled: false, callsTool: false };
  switch (r.type) {
    case 'user':
      if (hasPart(r.content, 'functionResponse')) return { ...base, role: 'tool-result' };
      return isIgnored(partsText(r.content).trim()) ? null : { ...base, role: 'person' };
    case 'gemini': {
      const calls = Array.isArray(r.toolCalls) ? r.toolCalls.map(obj) : [];
      return {
        ...base,
        role: 'model',
        promptTokens: count(obj(r.tokens).input),
        tools: calls.length,
        cancelled: calls.length > 0 && calls.every(call => call.status === 'cancelled'),
        callsTool: hasPart(r.content, 'functionCall') || (text === '' && calls.length === 0),
      };
    }
    case 'error':
      return { ...base, role: 'stop' };
    case 'info':
      return /cancel/i.test(text) ? { ...base, role: 'stop' } : null;
    default:
      return null;
  }
}

export type Phase =
  /** No request yet. */
  | 'new'
  /** The model is working on a request or on a tool's result. */
  | 'thinking'
  /** The model asked for a tool: running, or waiting for permission. */
  | 'tool'
  /** The last thing written is a reply. Usually the end of the turn, but it may still call a tool. */
  | 'replied'
  | 'stopped';

export class ChatTail {
  sessionId: string | null = null;
  startedAt: number | null = null;
  summary: string | null = null;
  lastActivityAt: number | null = null;
  private readonly source: JsonlTail;
  private messages = new Map<string, Message>();
  private ledger = new UsageLedger();

  constructor(file: string) {
    this.source = new JsonlTail(file, line => this.line(line), () => this.reset());
  }

  get file(): string {
    return this.source.file;
  }

  get usage(): UsageSummary {
    return this.ledger.summary;
  }

  poll(): Promise<boolean> {
    return this.source.poll();
  }

  /** Everything the board shows, worked out from the messages as they stand after any rewind. */
  read() {
    let phase: Phase = 'new';
    /** When the current phase of work, or of rest, began. */
    let turnStartedAt: number | null = null;
    let lastAt: number | null = null;
    let prompts = 0;
    let toolCalls = 0;
    let first: string | null = null;
    let prompt: Message | null = null;
    let reply: Message | null = null;
    let model: string | null = null;
    let contextTokens = 0;
    for (const m of this.messages.values()) {
      lastAt = m.at ?? lastAt;
      toolCalls += m.tools;
      if (m.role === 'person') {
        prompts++;
        first ??= m.text;
        prompt = m;
        // A message sent while the model is at work joins the turn that is running.
        if (phase === 'new' || phase === 'replied' || phase === 'stopped') turnStartedAt = m.at;
        phase = 'thinking';
      } else if (m.role === 'tool-result') {
        phase = 'thinking';
      } else if (m.role === 'stop') {
        phase = 'stopped';
        if (m.text) reply = m;
      } else {
        model = m.model ?? model;
        if (m.promptTokens > 0) contextTokens = m.promptTokens;
        if (m.text) reply = m;
        phase = m.cancelled ? 'stopped' : m.callsTool ? 'tool' : m.tools > 0 ? 'thinking' : 'replied';
      }
    }
    return {
      phase, turnStartedAt, lastAt, prompts, toolCalls, model, contextTokens,
      title: this.summary ?? (first && oneLine(first, 80)),
      lastPrompt: prompt && clip(prompt.text, 600),
      lastReply: reply && mapWording(reply.role === 'stop' ? localized(`Dừng: ${reply.text}`, `Stopped: ${reply.text}`) : reply.text, text => clip(text, 1500)),
      lastReplyAt: reply?.at ?? null,
    };
  }

  private reset(): void {
    this.messages = new Map();
    this.ledger = new UsageLedger();
    this.lastActivityAt = null;
  }

  private line(line: string): void {
    const record = parseObject(line);
    if (!record) return;
    if (typeof record.$rewindTo === 'string') this.rewind(record.$rewindTo);
    else if (typeof record.id === 'string') this.message(record.id, record);
    else this.metadata(isObject(record.$set) ? record.$set : record);
  }

  private message(id: string, record: Json): void {
    this.touch(record.timestamp);
    if (isObject(record.tokens)) {
      const t = record.tokens;
      // `input` is the whole prompt, cached part included; thoughts are billed as output.
      const usage = plainUsage({ input: Math.max(0, count(t.input) - count(t.cached)) + count(t.tool), output: count(t.output) + count(t.thoughts), cacheRead: count(t.cached), cacheWrite: 0 });
      if (promptTokens(usage) + usage.output > 0) this.ledger.record(id, str(record.model), usage);
    }
    const message = readMessage(record);
    if (message) this.messages.set(id, message);
  }

  private metadata(m: Json): void {
    this.sessionId = str(m.sessionId) ?? this.sessionId;
    this.startedAt = parseTime(m.startTime) ?? this.startedAt;
    this.summary = str(m.summary) ?? this.summary;
    this.touch(m.lastUpdated);
    // Compressing the history replaces every message at once.
    if (!Array.isArray(m.messages)) return;
    this.messages = new Map();
    for (const message of m.messages) if (isObject(message) && typeof message.id === 'string') this.message(message.id, message);
  }

  /** Drops the message and all that came after it. What they used stays used. */
  private rewind(id: string): void {
    const ids = [...this.messages.keys()];
    const from = ids.indexOf(id);
    for (const dropped of from === -1 ? ids : ids.slice(from)) this.messages.delete(dropped);
  }

  private touch(time: unknown): void {
    const at = parseTime(time);
    if (at !== null && at > (this.lastActivityAt ?? 0)) this.lastActivityAt = at;
  }
}
