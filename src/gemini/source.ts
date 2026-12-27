// Gemini CLI, and the VS Code extension's agent mode, which is the same program. It keeps no list
// of running sessions and holds no locks, so all there is to go by is what a conversation's file
// says and when it was last written to.

import path from 'node:path';
import type { AgentSession, AgentSource, SessionDetails } from '../agent.ts';
import { oneLine } from '../json.ts';
import { type Localized, localized } from '../language.ts';
import { baseName, isDirectory } from '../paths.ts';
import { contextWindowOf } from '../pricing.ts';
import { addUsage, emptyUsage, type SessionStatus, type SourceHealth, type SubagentView } from '../types.ts';
import { ChatTail } from './chat.ts';
import { type ChatFile, geminiHome, listChats, listSubagentChats, projectRoot } from './files.ts';

/** A reply followed by this much silence is the end of the turn; sooner, a tool call may still come. */
const REPLY_SETTLE_MS = 8_000;
/** A turn that writes nothing for this long may as well have been killed. */
const SILENT_MS = 10 * 60_000;
const SUBAGENT_RECENT_MS = 120_000;
const SUBAGENT_SCAN_MS = 5_000;
/** The id that every session of the VS Code extension goes by. */
const EXTENSION_ID = 'a2a-server';

class GeminiSession implements AgentSession {
  readonly key: string;
  status: SessionStatus = 'unknown';
  statusSince: number | null = null;
  private readonly chat: ChatFile;
  private readonly tail: ChatTail;
  private readonly cwd: string;
  private readonly subagents = new Map<string, ChatTail>();
  private nextSubagentScanAt = 0;
  private read: ReturnType<ChatTail['read']>;

  constructor(chat: ChatFile) {
    this.key = `gemini:${chat.id}`;
    this.chat = chat;
    this.tail = new ChatTail(chat.file);
    this.cwd = projectRoot(chat.projectDir);
    this.read = this.tail.read();
  }

  /** Every start of the extension leaves a file behind in which nobody has asked for anything. */
  get used(): boolean {
    return this.read.prompts > 0;
  }

  async poll(now: number): Promise<void> {
    if (await this.tail.poll()) this.read = this.tail.read();
    this.judge(now);
    const { sessionId } = this.tail;
    if (!sessionId || now < this.nextSubagentScanAt) return;
    this.nextSubagentScanAt = now + SUBAGENT_SCAN_MS;
    const startedAt = this.tail.startedAt ?? 0;
    for (const { file, modifiedAt } of await listSubagentChats(this.chat, sessionId)) {
      if (modifiedAt < startedAt) continue;
      let tail = this.subagents.get(file);
      if (!tail) {
        tail = new ChatTail(file);
        this.subagents.set(file, tail);
      }
      await tail.poll();
    }
  }

  private judge(now: number): void {
    const { phase, turnStartedAt, lastAt } = this.read;
    const silence = now - Math.max(this.tail.lastActivityAt ?? 0, ...[...this.subagents.values()].map(t => t.lastActivityAt ?? 0));
    const working = phase === 'thinking' || phase === 'tool' || (phase === 'replied' && silence < REPLY_SETTLE_MS);
    if (!working) [this.status, this.statusSince] = ['idle', lastAt];
    else if (silence < SILENT_MS) [this.status, this.statusSince] = ['busy', turnStartedAt];
    else [this.status, this.statusSince] = ['unknown', this.tail.lastActivityAt];
  }

  private note(status: SessionStatus): Localized | null {
    if (status === 'unknown') {
      return localized(
        'Đang làm dở thì ngừng ghi. Có thể đang chờ bạn duyệt quyền, hoặc đã bị tắt.',
        'Went silent in the middle of a turn. It may be waiting for your permission, or it was closed.',
      );
    }
    return status === 'busy' && this.read.phase === 'tool' ? localized('Đang chạy tool, hoặc chờ bạn duyệt quyền', 'Running a tool, or waiting for your permission') : null;
  }

  details(status: SessionStatus, now: number): SessionDetails {
    const { read, tail, cwd } = this;
    const project = baseName(cwd || this.chat.projectDir);
    const subagentUsage = emptyUsage();
    const subagents: SubagentView[] = [];
    for (const sub of this.subagents.values()) {
      const s = sub.read();
      addUsage(subagentUsage, sub.usage);
      const recent = sub.lastActivityAt !== null && now - sub.lastActivityAt < SUBAGENT_RECENT_MS;
      subagents.push({
        id: path.basename(sub.file, '.jsonl'),
        type: 'subagent',
        description: s.lastPrompt && oneLine(s.lastPrompt, 120),
        model: s.model,
        state: status === 'busy' && recent && s.phase !== 'replied' ? 'running' : 'finished',
        usage: sub.usage,
        lastActivityAt: sub.lastActivityAt,
      });
    }
    const window = contextWindowOf(read.model);
    return {
      sessionId: tail.sessionId,
      pid: null,
      name: read.title ?? (project || 'Session'),
      cwd,
      project,
      kind: 'interactive',
      entrypoint: tail.sessionId === EXTENSION_ID ? 'gemini-vscode' : null,
      version: null,
      state: null,
      waitingFor: null,
      waitingLabel: null,
      note: this.note(status),
      startedAt: tail.startedAt,
      promptedAt: null,
      model: read.model,
      contextTokens: read.contextTokens,
      contextWindow: window !== null && read.contextTokens <= window ? window : null,
      usage: tail.usage,
      subagentUsage,
      subagents,
      prompts: read.prompts,
      toolCalls: read.toolCalls,
      activeTools: [],
      lastPrompt: read.lastPrompt,
      lastReply: read.lastReply,
      lastReplyAt: read.lastReplyAt,
      lastActivityAt: tail.lastActivityAt,
      transcriptPath: tail.file,
    };
  }
}

export class GeminiSource implements AgentSource {
  readonly agent = 'gemini';
  readonly watchDir = null;
  private readonly home: string;
  /** Closing Gemini leaves no trace, so a conversation leaves the board after this much silence. */
  private readonly quietMs: number;
  private sessions = new Map<string, GeminiSession>();

  constructor(options: { quietMs: number; home?: string }) {
    this.home = options.home ?? geminiHome();
    this.quietMs = options.quietMs;
  }

  installed(): boolean {
    return isDirectory(path.join(this.home, 'tmp'));
  }

  async list(now: number): Promise<AgentSession[]> {
    const next = new Map<string, GeminiSession>();
    for (const chat of await listChats(this.home)) {
      if (now - chat.modifiedAt > this.quietMs) continue;
      const session = this.sessions.get(chat.id) ?? new GeminiSession(chat);
      // The status comes from the file, so nothing is listed before its file has been read.
      if (!session.used) await session.poll(now).catch(() => {});
      next.set(chat.id, session);
    }
    this.sessions = next;
    return [...next.values()].filter(session => session.used);
  }

  health(): SourceHealth {
    return { agent: this.agent, ok: true, warning: null };
  }

  /** Gemini keeps its usage limits to itself. */
  quota(): null {
    return null;
  }

  async refreshQuota(): Promise<void> {}
}
