// Usage limits, as Codex notes them in a thread's log after every response. There is no fresher
// figure on disk: between responses the last one stands, and once its period is over it is void.

import { count, num, obj, parseTime, str, type Json } from '../json.ts';
import { type Localized, localized, mapWording } from '../language.ts';
import type { QuotaLimit, QuotaView } from '../types.ts';

export interface LimitReading {
  at: number;
  limits: Json;
}

const DAY_MS = 86_400_000;
/** Older than this, the figures say nothing about today. */
const MAX_AGE_MS = 7 * DAY_MS;

function windowLabel(minutes: number | null): Localized {
  if (minutes === null) return localized('Hạn mức', 'Limit');
  if (minutes === 10_080) return localized('Tuần này', 'This week');
  const days = Math.round(minutes / 1_440);
  if (minutes >= 1_440) return localized(`${days} ngày`, days === 1 ? '1 day' : `${days} days`);
  const hours = Math.round(minutes / 60);
  return minutes >= 60 ? localized(`Phiên ${hours} giờ`, `${hours}-hour session`) : localized(`Phiên ${minutes} phút`, `${minutes}-minute session`);
}

export class LimitBook {
  /** The latest reading of each limit. Codex can report several, each in a record of its own. */
  private readonly byId = new Map<string, LimitReading>();

  /** Takes a `token_count` record; ignores it when it says nothing about limits. */
  note(record: Json): void {
    const at = parseTime(record.timestamp);
    const limits = obj(obj(record.payload).rate_limits);
    if (at === null || (num(obj(limits.primary).used_percent) === null && num(obj(limits.secondary).used_percent) === null)) return;
    const id = str(limits.limit_id) ?? 'codex';
    const known = this.byId.get(id);
    if (!known || known.at < at) this.byId.set(id, { at, limits });
  }

  view(now: number): QuotaView | null {
    const current = [...this.byId.values()].filter(reading => now - reading.at < MAX_AGE_MS);
    if (current.length === 0) return null;
    const limits: QuotaLimit[] = [];
    for (const { limits: report } of current) {
      const name = str(report.limit_name);
      for (const key of ['primary', 'secondary']) {
        const window = obj(report[key]);
        const percent = num(window.used_percent);
        if (percent === null) continue;
        const resetsAt = count(window.resets_at) * 1000;
        const over = resetsAt > 0 && resetsAt <= now;
        const label = windowLabel(num(window.window_minutes));
        limits.push({
          kind: key,
          label: name ? mapWording(label, text => `${text} · ${name}`) : label,
          percent: over ? 0 : Math.round(percent),
          resetsAt: resetsAt > now ? new Date(resetsAt).toISOString() : null,
          severity: null,
          active: true,
        });
      }
    }
    return { agent: 'codex', fetchedAt: Math.max(...current.map(reading => reading.at)), ok: true, error: null, limits, rawLines: [] };
  }
}
