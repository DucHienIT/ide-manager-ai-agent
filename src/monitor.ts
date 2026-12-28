// Keeps a live picture of every AI agent session on this machine: who is running, in what state,
// how many tokens it has used. How to find and read a session is up to each agent's source; this
// file only follows them over time. Read-only: nothing here writes to an agent's files or sessions.

import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import type { AgentSession, AgentSource } from './agent.ts';
import type { AgentId, SessionStatus, SessionView, Snapshot } from './types.ts';

export type MonitorSnapshot = Omit<Snapshot, 'settings' | 'host' | 'version'>;

export interface Transition {
  key: string;
  from: SessionStatus;
  to: SessionStatus;
  at: number;
  /** How long the session had been busy when it left that state; null when not known. */
  busyForMs: number | null;
}

export interface MonitorOptions {
  listIntervalMs: number;
  tailIntervalMs: number;
  /** 0 turns the periodic quota check off. */
  quotaIntervalMs: number;
  now: () => number;
}

interface Tracked {
  agent: AgentId;
  session: AgentSession;
  status: SessionStatus;
  statusSince: number | null;
}

const WATCH_DEBOUNCE_MS = 150;

/** Runs one job at a time; asked again meanwhile, runs it once more afterwards. */
class Repeater {
  private readonly job: () => Promise<void>;
  private running = false;
  private again = false;

  constructor(job: () => Promise<void>) {
    this.job = job;
  }

  async run(): Promise<void> {
    if (this.running) {
      this.again = true;
      return;
    }
    this.running = true;
    try {
      await this.job();
    } finally {
      this.running = false;
    }
    if (this.again) {
      this.again = false;
      void this.run();
    }
  }
}

export class Monitor extends EventEmitter<{ change: [MonitorSnapshot]; transition: [Transition] }> {
  private readonly sources: AgentSource[];
  private readonly options: MonitorOptions;
  /** One per source, so that a slow one never holds up the others. */
  private readonly listers: Map<AgentSource, Repeater>;
  private readonly tracked = new Map<string, Tracked>();
  private quotaRefreshing = false;
  private tailing = false;
  private lastPublished = '';
  private timers: NodeJS.Timeout[] = [];
  private readonly watchTimers = new Map<AgentSource, NodeJS.Timeout>();
  private watchers: fs.FSWatcher[] = [];

  constructor(sources: AgentSource[], options: MonitorOptions) {
    super();
    this.sources = sources;
    this.options = options;
    this.listers = new Map(sources.map(source => [source, new Repeater(() => this.refreshSource(source))]));
  }

  start(): void {
    const { listIntervalMs, tailIntervalMs, quotaIntervalMs } = this.options;
    this.timers.push(setInterval(() => void this.refreshList(), listIntervalMs));
    this.timers.push(setInterval(() => void this.refreshSessions(), tailIntervalMs));
    if (quotaIntervalMs > 0) this.timers.push(setInterval(() => void this.refreshQuota(), quotaIntervalMs));
    for (const source of this.sources) {
      if (!source.watchDir) continue;
      try {
        const watcher = fs.watch(source.watchDir, { persistent: false }, () => this.listSoon(source));
        watcher.on('error', () => watcher.close());
        this.watchers.push(watcher);
      } catch {
        // No watcher (folder missing, platform limits): the interval poll still covers it.
      }
    }
    void this.refreshNow();
    if (quotaIntervalMs > 0) void this.refreshQuota();
  }

  stop(): void {
    for (const timer of this.timers) clearInterval(timer);
    this.timers = [];
    for (const timer of this.watchTimers.values()) clearTimeout(timer);
    this.watchTimers.clear();
    for (const watcher of this.watchers) watcher.close();
    this.watchers = [];
  }

  snapshot(): MonitorSnapshot {
    const now = this.options.now();
    const sessions = [...this.tracked.values()].map(t => this.view(t, now));
    sessions.sort((a, b) => (a.startedAt ?? 0) - (b.startedAt ?? 0));
    const installed = this.sources.filter(source => source.installed());
    return {
      generatedAt: now,
      agents: installed.map(source => source.agent),
      sessions,
      quotas: installed.map(source => source.quota(now)).filter(quota => quota !== null),
      quotaRefreshing: this.quotaRefreshing,
      sources: installed.map(source => source.health()),
    };
  }

  session(key: string): SessionView | null {
    const t = this.tracked.get(key);
    return t ? this.view(t, this.options.now()) : null;
  }

  async refreshQuota(): Promise<void> {
    if (this.quotaRefreshing) return;
    this.quotaRefreshing = true;
    this.publish();
    try {
      await Promise.all(this.sources.filter(source => source.installed()).map(source => source.refreshQuota(this.options.now())));
    } finally {
      this.quotaRefreshing = false;
      this.publish();
    }
  }

  /** One full pass, awaited. Lets tests and the first render avoid timers. */
  async refreshNow(): Promise<void> {
    await this.refreshList();
    await this.refreshSessions();
  }

  private listSoon(source: AgentSource): void {
    if (this.watchTimers.has(source)) return;
    const timer = setTimeout(() => {
      this.watchTimers.delete(source);
      void this.listers.get(source)?.run();
    }, WATCH_DEBOUNCE_MS);
    this.watchTimers.set(source, timer);
  }

  private async refreshList(): Promise<void> {
    await Promise.all([...this.listers.values()].map(lister => lister.run()));
  }

  private async refreshSource(source: AgentSource): Promise<void> {
    const sessions = source.installed() ? await source.list(this.options.now()) : [];
    this.reconcile(source, sessions);
    this.publish();
  }

  private reconcile(source: AgentSource, sessions: AgentSession[]): void {
    const now = this.options.now();
    const open = new Set<string>();
    for (const session of sessions) {
      // Claude Code goes on listing background sessions that are over; the board shows only open ones.
      if (session.status === 'ended') continue;
      open.add(session.key);
      const t = this.tracked.get(session.key);
      if (t) {
        t.session = session;
        this.sync(t, now);
      } else {
        this.tracked.set(session.key, { agent: source.agent, session, status: session.status, statusSince: session.statusSince });
      }
    }
    for (const [key, t] of this.tracked) if (t.agent === source.agent && !open.has(key)) this.tracked.delete(key);
  }

  /** Takes over the status the session reports about itself. */
  private sync(t: Tracked, now: number): void {
    const { key, status, statusSince } = t.session;
    if (t.status === status) {
      t.statusSince = statusSince ?? t.statusSince;
      return;
    }
    const from = t.status;
    const busyForMs = from === 'busy' && t.statusSince !== null ? Math.max(0, now - t.statusSince) : null;
    t.status = status;
    t.statusSince = statusSince ?? now;
    this.emit('transition', { key, from, to: status, at: now, busyForMs });
  }

  private async refreshSessions(): Promise<void> {
    if (this.tailing) return;
    this.tailing = true;
    try {
      for (const [key, t] of [...this.tracked]) {
        try {
          await t.session.poll(this.options.now());
        } catch {
          // A file vanished or was locked mid-read; the next tick tries again.
          continue;
        }
        // It may have been closed while its files were being read.
        if (this.tracked.get(key) === t) this.sync(t, this.options.now());
      }
    } finally {
      this.tailing = false;
    }
    this.publish();
  }

  private publish(): void {
    const snap = this.snapshot();
    const comparable = JSON.stringify({ ...snap, generatedAt: 0 });
    if (comparable === this.lastPublished) return;
    this.lastPublished = comparable;
    this.emit('change', snap);
  }

  private view(t: Tracked, now: number): SessionView {
    return { ...t.session.details(t.status, now), key: t.session.key, agent: t.agent, status: t.status, statusSince: t.statusSince };
  }
}
