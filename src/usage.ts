import { costOfCall, type CallUsage } from './pricing.ts';
import { emptyUsage, type UsageSummary } from './types.ts';

/**
 * Sums usage over unique API responses. Every agent writes some responses to its log more than
 * once (Claude Code one line per content block, Gemini the whole message again when it changes),
 * so counting lines would multiply the totals.
 */
export class UsageLedger {
  readonly summary: UsageSummary = emptyUsage();
  private readonly byId = new Map<string, { usage: CallUsage; cost: number | null; signature: string }>();

  record(id: string, model: string | null, usage: CallUsage): void {
    const signature = `${usage.input}/${usage.output}/${usage.cacheRead}/${usage.cacheWrite5m}/${usage.cacheWrite1h}`;
    const previous = this.byId.get(id);
    if (previous) {
      if (previous.signature === signature) return;
      this.apply(previous.usage, previous.cost, -1);
    }
    const cost = costOfCall(model, usage);
    this.byId.set(id, { usage, cost, signature });
    this.apply(usage, cost, 1);
  }

  private apply(u: CallUsage, cost: number | null, sign: 1 | -1): void {
    const s = this.summary;
    s.tokens.input += sign * u.input;
    s.tokens.output += sign * u.output;
    s.tokens.cacheRead += sign * u.cacheRead;
    s.tokens.cacheWrite5m += sign * u.cacheWrite5m;
    s.tokens.cacheWrite1h += sign * u.cacheWrite1h;
    s.apiCalls += sign;
    if (cost === null) s.unpricedCalls += sign;
    else s.costUsd += sign * cost;
  }
}

/** Everything a response used, for agents that report neither cache TTLs nor pricing extras. */
export function plainUsage(tokens: { input: number; output: number; cacheRead: number; cacheWrite: number }): CallUsage {
  return { input: tokens.input, output: tokens.output, cacheRead: tokens.cacheRead, cacheWrite5m: tokens.cacheWrite, cacheWrite1h: 0, fast: false, geoUs: false, webSearches: 0 };
}

/** All prompt-side tokens of one response: what the model had to read. */
export function promptTokens(u: CallUsage): number {
  return u.input + u.cacheRead + u.cacheWrite5m + u.cacheWrite1h;
}
