// Codex (CLI, IDE extension and desktop app alike). Which threads are open comes from the locks
// Codex holds on them; everything else, status included, from the threads' own logs.

import fsp from 'node:fs/promises';
import path from 'node:path';
import type { AgentSession, AgentSource, SessionDetails } from '../agent.ts';
import { oneLine, parseObject } from '../json.ts';
import { waitingLabel } from '../labels.ts';
import { localized, mapWording, type Wording } from '../language.ts';
import { baseName, isDirectory } from '../paths.ts';
import { addUsage, emptyUsage, type QuotaView, type SessionStatus, type SourceHealth, type SubagentView } from '../types.ts';
import { codexHome, listRollouts, readEnd, readMeta, readOpenThreads, readThreadNames, type Rollout, type ThreadMeta } from './files.ts';
import { LimitBook } from './limits.ts';
import { RolloutTail } from './rollout.ts';

const HELPER_SCAN_BUSY_MS = 3_000;
const HELPER_SCAN_QUIET_MS = 15_000;
/** A turn that began before the thread was opened ran in an earlier process, and died with it. */
const OPENED_SLACK_MS = 2_000;
/** After the person allows a command it stays pending while it runs, so this is only ever a guess. */
const APPROVAL_HINT_MS = 5_000;
const MAX_LISTED = 40;
/** Codex's automatic reviewer: a short-lived thread for every few commands. */
const GUARDIAN = 'guardian';

interface Helper {
  meta: ThreadMeta;
  tail: RolloutTail;
}

class CodexSession implements AgentSession {
  readonly key: string;
  name: string | null = null;
  openedAt = 0;
  private readonly meta: ThreadMeta;
  private readonly tail: RolloutTail;
  private readonly limits: LimitBook;
  private readonly helpers = new Map<string, Helper>();
  private nextHelperScanAt = 0;

  constructor(meta: ThreadMeta, file: string, limits: LimitBook) {
    this.key = `codex:${meta.id}`;
    this.meta = meta;
    this.limits = limits;
    this.tail = new RolloutTail(file, limits);
  }

  get file(): string {
    return this.tail.file;
  }

  /** A thread working for this one: a subagent, or the automatic reviewer. */
  addHelper(meta: ThreadMeta, file: string): void {
    if (!this.helpers.has(meta.id)) this.helpers.set(meta.id, { meta, tail: new RolloutTail(file, this.limits) });
  }

  private get current(): { status: SessionStatus; since: number | null } {
    const s = this.tail.state;
    // An open question counts whether or not the turn goes on: Codex may work around it for half an
    // hour, or end the turn without an answer, and either way it is the person's move.
    if (s.openQuestion) return { status: 'waiting', since: s.openQuestion.at };
    if (!this.running) return { status: 'idle', since: s.turnStartedAt !== null ? s.lastActivityAt : s.turnEndedAt };
    const question = this.tail.blockingQuestion();
    return question ? { status: 'waiting', since: question.startedAt } : { status: 'busy', since: s.turnStartedAt };
  }

  private get running(): boolean {
    const { turnStartedAt } = this.tail.state;
    return turnStartedAt !== null && turnStartedAt >= this.openedAt - OPENED_SLACK_MS;
  }

  get status(): SessionStatus {
    return this.current.status;
  }

  get statusSince(): number | null {
    return this.current.since;
  }

  async poll(now: number): Promise<void> {
    await this.tail.poll();
    if (now < this.nextHelperScanAt) return;
    for (const helper of this.helpers.values()) await helper.tail.poll();
    this.nextHelperScanAt = now + (this.running ? HELPER_SCAN_BUSY_MS : HELPER_SCAN_QUIET_MS);
  }

  private helperViews(): SubagentView[] {
    const views: SubagentView[] = [];
    const reviews = emptyUsage();
    let reviewer: SubagentView | null = null;
    for (const { meta, tail } of this.helpers.values()) {
      const s = tail.state;
      const isReviewer = meta.role === GUARDIAN;
      if (isReviewer) addUsage(reviews, tail.usage);
      const view: SubagentView = {
        id: isReviewer ? GUARDIAN : meta.id,
        type: meta.role,
        description: isReviewer ? localized('Tự động duyệt lệnh', 'Automatic command approval') : (s.lastPrompt && mapWording(s.lastPrompt, text => oneLine(text, 120))),
        model: s.model,
        // The reviewer blinks on and off with every command; as "running" it would only be noise.
        state: !isReviewer && s.turnStartedAt !== null ? 'running' : 'finished',
        usage: isReviewer ? reviews : tail.usage,
        lastActivityAt: s.lastActivityAt,
      };
      if (!isReviewer) views.push(view);
      else if (!reviewer || (view.lastActivityAt ?? 0) > (reviewer.lastActivityAt ?? 0)) reviewer = view;
    }
    views.sort((a, b) => Number(b.state === 'running') - Number(a.state === 'running') || (b.lastActivityAt ?? 0) - (a.lastActivityAt ?? 0));
    if (reviewer && reviews.apiCalls > 0) views.push(reviewer);
    return views.slice(0, MAX_LISTED);
  }

  private note(status: SessionStatus, now: number): Wording | null {
    const s = this.tail.state;
    if (status === 'waiting') {
      if (!s.openQuestion) return this.tail.blockingQuestion()?.hint ?? null;
      const { text } = s.openQuestion;
      return this.running ? localized(`${text} (Codex vẫn đang làm tiếp)`, `${text} (Codex is still working)`) : text;
    }
    if (status !== 'busy') return null;
    const asking = s.asksPerson && [...s.pendingTools.values()].some(tool => tool.needsApproval && now - (tool.startedAt ?? now) >= APPROVAL_HINT_MS);
    return asking ? localized('có thể đang chờ bạn duyệt quyền', 'may be waiting for your permission') : null;
  }

  details(status: SessionStatus, now: number): SessionDetails {
    const { meta, tail } = this;
    const s = tail.state;
    const project = meta.cwd ? baseName(meta.cwd) : '';
    const subagentUsage = emptyUsage();
    for (const helper of this.helpers.values()) addUsage(subagentUsage, helper.tail.usage);
    const waitingFor = status === 'waiting' ? 'input needed' : null;
    const tools = [...s.pendingTools.values()].sort((a, b) => (b.startedAt ?? 0) - (a.startedAt ?? 0));
    return {
      sessionId: meta.id,
      pid: null,
      name: this.name ?? ((s.lastPrompt && mapWording(s.lastPrompt, text => oneLine(text, 80))) || project || 'Thread'),
      cwd: meta.cwd,
      project,
      kind: meta.source === 'exec' ? 'exec' : 'interactive',
      entrypoint: meta.originator ?? meta.source,
      version: meta.version,
      state: null,
      waitingFor,
      waitingLabel: waitingFor && waitingLabel(waitingFor),
      note: this.note(status, now),
      startedAt: meta.startedAt,
      promptedAt: null,
      model: s.model,
      contextTokens: s.contextTokens,
      contextWindow: s.contextWindow !== null && s.contextTokens <= s.contextWindow ? s.contextWindow : null,
      usage: tail.usage,
      subagentUsage,
      subagents: this.helperViews(),
      prompts: s.prompts,
      toolCalls: s.toolCalls,
      activeTools: status === 'busy' ? tools.slice(0, 4).map(({ name, hint, startedAt }) => ({ name, hint, startedAt })) : [],
      lastPrompt: s.lastPrompt,
      lastReply: s.lastReply,
      lastReplyAt: s.lastReplyAt,
      lastActivityAt: s.lastActivityAt,
      transcriptPath: tail.file,
    };
  }
}

/** How many of the latest threads to search for usage limits, and how much of the end of each. */
const LIMIT_FILES = 4;
const LIMIT_TAIL_BYTES = 512 * 1024;
const RECENT_MS = 2 * 86_400_000;

export class CodexSource implements AgentSource {
  readonly agent = 'codex';
  readonly watchDir = null;
  private readonly home: string;
  private readonly openThreads: (home: string) => Map<string, number> | null;
  private readonly limits = new LimitBook();
  private readonly metas = new Map<string, ThreadMeta>();
  private sessions = new Map<string, CodexSession>();
  private warning: Wording | null = null;

  constructor(home: string = codexHome(), openThreads: (home: string) => Map<string, number> | null = readOpenThreads) {
    this.home = home;
    this.openThreads = openThreads;
  }

  installed(): boolean {
    return isDirectory(path.join(this.home, 'sessions'));
  }

  async list(now: number): Promise<AgentSession[]> {
    const open = this.openThreads(this.home);
    if (open === null) {
      await this.checkOutdated(now);
      this.sessions.clear();
      return [];
    }
    this.warning = null;
    if (open.size === 0) {
      this.sessions.clear();
      return [];
    }

    const rollouts = await listRollouts(this.home);
    const names = readThreadNames(this.home);
    const next = new Map<string, CodexSession>();
    let earliest: string | null = null;
    for (const [id, openedAt] of open) {
      // A thread gets its file with its first message.
      const rollout = rollouts.get(id);
      if (!rollout) continue;
      const meta = await this.metaOf(rollout);
      if (!meta?.root) continue;
      const known = this.sessions.get(id);
      const session = known?.file === rollout.file ? known : new CodexSession(meta, rollout.file, this.limits);
      session.openedAt = openedAt;
      session.name = names.get(id) ?? null;
      next.set(id, session);
      if (earliest === null || rollout.started < earliest) earliest = rollout.started;
    }

    // A helper is never older than the thread it works for, which keeps this from reading every file.
    for (const rollout of rollouts.values()) {
      if (earliest === null || rollout.started < earliest || next.has(rollout.threadId)) continue;
      const meta = await this.metaOf(rollout);
      const owner = meta && next.get(this.rootOf(meta));
      if (owner && meta) owner.addHelper(meta, rollout.file);
    }

    // The status comes from the log, so a thread is not listed before its log has been read.
    for (const [id, session] of next) if (this.sessions.get(id) !== session) await session.poll(now).catch(() => {});
    this.sessions = next;
    return [...next.values()];
  }

  health(): SourceHealth {
    return { agent: this.agent, ok: this.warning === null, warning: this.warning };
  }

  quota(now: number): QuotaView | null {
    return this.limits.view(now);
  }

  /** Open threads keep the figures current by themselves; this covers the time none is open. */
  async refreshQuota(): Promise<void> {
    const files = [...(await listRollouts(this.home)).values()].map(rollout => rollout.file);
    const dated = await Promise.all(files.map(async file => ({ file, at: (await fsp.stat(file).catch(() => null))?.mtimeMs ?? 0 })));
    dated.sort((a, b) => b.at - a.at);
    for (const { file } of dated.slice(0, LIMIT_FILES)) {
      for (const line of await readEnd(file, LIMIT_TAIL_BYTES)) {
        if (!line.includes('"rate_limits"') || !line.slice(0, 200).includes('"token_count"')) continue;
        const record = parseObject(line);
        if (record) this.limits.note(record);
      }
    }
  }

  private async metaOf(rollout: Rollout): Promise<ThreadMeta | null> {
    const known = this.metas.get(rollout.threadId);
    if (known) return known;
    const meta = await readMeta(rollout.file).catch(() => null);
    if (meta) this.metas.set(rollout.threadId, meta);
    return meta;
  }

  /** Helpers can have helpers of their own; follow them up to the thread the person sees. */
  private rootOf(meta: ThreadMeta): string {
    let current = meta;
    for (let depth = 0; depth < 8 && current.parentId; depth++) {
      const parent = this.metas.get(current.parentId);
      if (!parent) return current.parentId;
      current = parent;
    }
    return current.id;
  }

  /** Only worth a warning to someone who is actually using this old Codex. */
  private async checkOutdated(now: number): Promise<void> {
    const latest = [...(await listRollouts(this.home)).values()].reduce((max, r) => (r.started > max ? r.started : max), '');
    const startedAt = Date.parse(latest.replace(/T(\d\d)-(\d\d)-(\d\d)$/, 'T$1:$2:$3'));
    this.warning =
      now - startedAt < RECENT_MS
        ? localized(
            'Bản Codex trên máy này quá cũ, không cho biết session nào đang mở. Cập nhật Codex để theo dõi được.',
            'Codex on this machine is too old to tell which sessions are open. Update Codex to see them here.',
          )
        : null;
  }
}
