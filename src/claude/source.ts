// Claude Code: the CLI lists its own sessions and their status; tokens, context and the current
// activity come from the transcript files.

import path from 'node:path';
import type { AgentSession, AgentSource, SessionDetails } from '../agent.ts';
import { waitingLabel } from '../labels.ts';
import { errorWording, inLanguage, localized, type Wording } from '../language.ts';
import { baseName, samePath } from '../paths.ts';
import { contextWindowOf } from '../pricing.ts';
import { addUsage, emptyUsage, type QuotaView, type SessionStatus, type SourceHealth } from '../types.ts';
import type { CliSession } from './cli.ts';
import type { SessionFileInfo } from './sessionFiles.ts';
import { SubagentTracker } from './subagents.ts';
import { TranscriptTail } from './transcript.ts';

/** The outside world, injectable so the logic can be tested without Claude Code installed. */
export interface ClaudeDeps {
  installed(): boolean;
  listSessions(): Promise<CliSession[]>;
  readSessionFiles(): Map<number, SessionFileInfo>;
  isProcessAlive(pid: number): boolean;
  findTranscript(cwd: string | null, sessionId: string): string | null;
  fetchQuota(): Promise<QuotaView>;
}

export interface ClaudeOptions {
  /** Working directory of our own quota probe; a session running there is ours and is not shown. */
  probeCwd: string;
  sessionsDir: string | null;
}

const TRANSCRIPT_LOOKUP_RETRY_MS = 5_000;
const SUBAGENT_SCAN_BUSY_MS = 3_000;
const SUBAGENT_SCAN_QUIET_MS = 15_000;

export function normalizeStatus(s: Pick<CliSession, 'status' | 'state'>): SessionStatus {
  if (s.status === 'busy' || s.status === 'idle' || s.status === 'waiting') return s.status;
  switch (s.state) {
    case 'working':
      return 'busy';
    case 'blocked':
      return 'waiting';
    case 'done':
    case 'failed':
    case 'stopped':
      return 'ended';
    default:
      return 'unknown';
  }
}

function sessionKey(s: CliSession): string | null {
  if (s.sessionId) return s.sessionId;
  if (s.id) return `bg:${s.id}`;
  return s.pid !== null ? `pid:${s.pid}` : null;
}

class ClaudeSession implements AgentSession {
  readonly key: string;
  status: SessionStatus = 'unknown';
  cli: CliSession;
  private file: SessionFileInfo | null = null;
  private tail: TranscriptTail | null = null;
  private subagents: SubagentTracker | null = null;
  private nextTranscriptLookupAt = 0;
  private nextSubagentScanAt = 0;
  private readonly findTranscript: ClaudeDeps['findTranscript'];

  constructor(key: string, cli: CliSession, findTranscript: ClaudeDeps['findTranscript']) {
    this.key = key;
    this.cli = cli;
    this.findTranscript = findTranscript;
  }

  adopt(cli: CliSession, files: Map<number, SessionFileInfo>): void {
    this.cli = cli;
    this.status = normalizeStatus(cli);
    const file = cli.pid !== null ? (files.get(cli.pid) ?? null) : null;
    // A pid can be reused: only trust the file when it describes this same conversation.
    this.file = file && (!cli.sessionId || file.sessionId === cli.sessionId) ? file : null;
  }

  /** Known only if the session file speaks of this same status. */
  get statusSince(): number | null {
    return this.file && this.file.status === this.cli.status ? this.file.statusUpdatedAt : null;
  }

  async poll(now: number): Promise<void> {
    const { sessionId, cwd } = this.cli;
    if (!this.tail && sessionId && now >= this.nextTranscriptLookupAt) {
      const file = this.findTranscript(cwd, sessionId);
      if (file) {
        this.tail = new TranscriptTail(file);
        this.subagents = new SubagentTracker(path.join(path.dirname(file), sessionId));
      } else {
        // A brand-new session has no transcript until its first message.
        this.nextTranscriptLookupAt = now + TRANSCRIPT_LOOKUP_RETRY_MS;
      }
    }
    if (this.tail) await this.tail.poll();
    if (this.subagents && now >= this.nextSubagentScanAt) {
      await this.subagents.poll();
      this.nextSubagentScanAt = now + (this.status === 'busy' ? SUBAGENT_SCAN_BUSY_MS : SUBAGENT_SCAN_QUIET_MS);
    }
  }

  details(status: SessionStatus, now: number): SessionDetails {
    const { cli, file, tail, subagents } = this;
    const state = tail?.state ?? null;
    const cwd = cli.cwd ?? file?.cwd ?? '';
    const project = cwd ? baseName(cwd) : '';
    const subagentUsage = subagents ? subagents.total() : emptyUsage();
    if (state) addUsage(subagentUsage, state.inlineSidechain.summary);
    const model = state?.model ?? null;
    const contextTokens = state?.contextTokens ?? 0;
    const window = contextWindowOf(model);
    const waitingFor = status === 'waiting' ? (cli.waitingFor ?? file?.waitingFor ?? null) : null;
    return {
      sessionId: cli.sessionId,
      pid: cli.pid,
      name: cli.name ?? state?.title ?? (project || 'Session'),
      cwd,
      project,
      kind: cli.kind ?? 'interactive',
      entrypoint: file?.entrypoint ?? null,
      version: file?.version ?? null,
      state: cli.state,
      waitingFor,
      waitingLabel: status === 'waiting' ? waitingLabel(waitingFor) : null,
      note: null,
      startedAt: cli.startedAt,
      promptedAt: file?.promptedAt ?? null,
      model,
      contextTokens,
      // A context larger than the table's window means the table is wrong for this model: show no ratio.
      contextWindow: window !== null && contextTokens <= window ? window : null,
      usage: state ? state.usage.summary : emptyUsage(),
      subagentUsage,
      subagents: subagents && state ? subagents.views(new Set(state.pendingTools.keys()), now) : [],
      prompts: state?.prompts ?? 0,
      toolCalls: state?.toolCalls ?? 0,
      activeTools: status === 'busy' && tail ? tail.activeTools() : [],
      lastPrompt: tail?.lastPrompt ?? null,
      lastReply: state?.lastReply ?? null,
      lastReplyAt: state?.lastReplyAt ?? null,
      lastActivityAt: state?.lastActivityAt ?? null,
      transcriptPath: tail?.file ?? null,
    };
  }
}

export class ClaudeSource implements AgentSource {
  readonly agent = 'claude';
  readonly watchDir: string | null;
  private readonly deps: ClaudeDeps;
  private readonly options: ClaudeOptions;
  private sessions = new Map<string, ClaudeSession>();
  private warning: Wording | null = null;
  private lastQuota: QuotaView | null = null;

  constructor(deps: ClaudeDeps, options: ClaudeOptions) {
    this.deps = deps;
    this.options = options;
    this.watchDir = options.sessionsDir;
  }

  installed(): boolean {
    return this.deps.installed();
  }

  async list(): Promise<AgentSession[]> {
    const files = this.deps.readSessionFiles();
    let listed: CliSession[];
    try {
      listed = await this.deps.listSessions();
      this.warning = null;
    } catch (err) {
      // Undocumented files instead of the documented command: usable, but the page says so.
      listed = [...files.values()].filter(f => f.pid !== null && this.deps.isProcessAlive(f.pid));
      const reason = errorWording(err);
      this.warning = localized(
        `Không chạy được “claude agents --json” (${inLanguage(reason, 'vi')}). Đang đọc thẳng file session của Claude, kém tin cậy hơn.`,
        `Could not run “claude agents --json” (${inLanguage(reason, 'en')}). Reading Claude's session files directly instead, which is less reliable.`,
      );
    }

    const next = new Map<string, ClaudeSession>();
    for (const cli of listed) {
      if (cli.cwd && samePath(cli.cwd, this.options.probeCwd)) continue;
      const key = sessionKey(cli);
      if (!key) continue;
      const session = this.sessions.get(key) ?? new ClaudeSession(key, cli, this.deps.findTranscript);
      session.adopt(cli, files);
      next.set(key, session);
    }
    this.sessions = next;
    return [...next.values()];
  }

  health(): SourceHealth {
    return { agent: this.agent, ok: this.warning === null, warning: this.warning };
  }

  quota(): QuotaView | null {
    return this.lastQuota;
  }

  async refreshQuota(): Promise<void> {
    const next = await this.deps.fetchQuota();
    // A failed check keeps the last good numbers on screen, with the error beside them.
    this.lastQuota = next.ok || !this.lastQuota?.ok ? next : { ...this.lastQuota, error: next.error };
  }
}
