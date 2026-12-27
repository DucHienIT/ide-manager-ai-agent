// Decides which status changes are worth interrupting the person for.

import { AGENT_NAMES, durationLabel } from './labels.ts';
import type { Transition } from './monitor.ts';
import type { SessionView } from './types.ts';

export interface AlertOptions {
  /** Turns shorter than this finish without a notification: the person was probably still watching. */
  minBusyMs: number;
  /** How long a session must stay idle before "done" is announced (it may pick up a queued prompt at once). */
  settleMs: number;
}

export interface AlertDeps {
  session(key: string): SessionView | null;
  send(title: string, body: string, sessionKey: string): void;
  enabled(): boolean;
}

function firstLine(text: string | null, max: number): string | null {
  const line = text
    ?.split(/\r?\n/)
    .map(l => l.replace(/^[#>*\-\s]+/, '').trim())
    .find(l => l.length > 0);
  if (!line) return null;
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

/** Which tool, and in which project. */
const where = (s: SessionView): string => [AGENT_NAMES[s.agent], s.project].filter(Boolean).join(' · ');

export class Alerts {
  private readonly deps: AlertDeps;
  private readonly options: AlertOptions;
  private readonly pendingDone = new Map<string, NodeJS.Timeout>();

  constructor(deps: AlertDeps, options: AlertOptions) {
    this.deps = deps;
    this.options = options;
  }

  handle(t: Transition): void {
    // Whatever happens next supersedes a "done" that has not been announced yet.
    const pending = this.pendingDone.get(t.key);
    if (pending) {
      clearTimeout(pending);
      this.pendingDone.delete(t.key);
    }
    if (t.to === 'waiting') {
      const s = this.deps.session(t.key);
      if (s && this.deps.enabled()) this.deps.send(`Cần bạn: ${s.name}`, `${where(s)} · ${s.waitingLabel ?? 'chờ bạn'}${s.note ? `\n${s.note}` : ''}`, t.key);
      return;
    }
    if (t.to === 'idle' && t.from === 'busy' && (t.busyForMs === null || t.busyForMs >= this.options.minBusyMs)) {
      const timer = setTimeout(() => {
        this.pendingDone.delete(t.key);
        this.announceDone(t);
      }, this.options.settleMs);
      this.pendingDone.set(t.key, timer);
    }
  }

  stop(): void {
    for (const timer of this.pendingDone.values()) clearTimeout(timer);
    this.pendingDone.clear();
  }

  private announceDone(t: Transition): void {
    const s = this.deps.session(t.key);
    if (!s || s.status !== 'idle' || !this.deps.enabled()) return;
    const ran = t.busyForMs !== null ? ` · chạy ${durationLabel(t.busyForMs)}` : '';
    const reply = firstLine(s.lastReply, 140);
    this.deps.send(`Xong lượt: ${s.name}`, `${where(s)}${ran}${reply ? `\n${reply}` : ''}`, t.key);
  }
}
