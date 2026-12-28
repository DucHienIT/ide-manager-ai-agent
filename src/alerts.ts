// Decides which status changes are worth interrupting the person for.

import { AGENT_NAMES, durationLabel, waitingLabel } from './labels.ts';
import { inLanguage, type Language, localized, type Wording } from './language.ts';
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
  language(): Language;
}

function firstLine(text: string | null, max: number): string | null {
  const line = text
    ?.split(/\r?\n/)
    .map(l => l.replace(/^[#>*\-\s]+/, '').trim())
    .find(l => l.length > 0);
  if (!line) return null;
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

/**
 * Session names and replies can hold anything. In the console a control character could rewrite
 * the screen or the clipboard, and a notification cannot carry one at all.
 */
const printable = (text: string): string => text.replace(/\p{Cc}/gu, ' ');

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
      if (!s || !this.deps.enabled()) return;
      const reason = this.say(s.waitingLabel ?? waitingLabel(s.waitingFor));
      const note = s.note && this.say(s.note);
      this.send(`${this.say(localized('Cần bạn', 'Needs you'))}: ${this.say(s.name)}`, [`${where(s)} · ${reason}`, note], t.key);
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

  private send(title: string, lines: (string | null)[], key: string): void {
    this.deps.send(printable(title), lines.flatMap(line => (line ? [printable(line)] : [])).join('\n'), key);
  }

  private say(wording: Wording): string {
    return inLanguage(wording, this.deps.language());
  }

  private announceDone(t: Transition): void {
    const s = this.deps.session(t.key);
    if (!s || s.status !== 'idle' || !this.deps.enabled()) return;
    const ran = t.busyForMs !== null ? ` · ${this.say(localized('chạy', 'ran for'))} ${durationLabel(t.busyForMs, this.deps.language())}` : '';
    const reply = firstLine(s.lastReply && this.say(s.lastReply), 140);
    this.send(`${this.say(localized('Xong lượt', 'Done'))}: ${this.say(s.name)}`, [`${where(s)}${ran}`, reply], t.key);
  }
}
