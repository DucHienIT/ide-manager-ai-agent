// API list prices, used to turn token counts into one comparable "API-equivalent" figure.
// On a subscription plan nothing is billed per token: the figure only weighs the token kinds
// against each other (a cache read is far cheaper than an output token).
//
// Source: https://platform.claude.com/docs/en/about-claude/pricing (read 2026-12-26).
// When a model is missing here its calls are reported as "unpriced" instead of being guessed.

/** One API response's usage, already split the way prices are. */
export interface CallUsage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite5m: number;
  cacheWrite1h: number;
  fast: boolean;
  geoUs: boolean;
  webSearches: number;
}

interface ModelPrice {
  /** USD per million tokens. */
  input: number;
  output: number;
  /** Cache hit price as a multiple of the input price. */
  cacheReadMult: number;
  contextWindow: number;
  /** Requests whose prompt exceeds `above` tokens pay these prices instead. */
  long?: { above: number; input: number; output: number };
  fast?: { input: number; output: number };
}

const CACHE_WRITE_5M_MULT = 1.25;
const CACHE_WRITE_1H_MULT = 2;
const GEO_US_MULT = 1.1;
const WEB_SEARCH_USD = 10 / 1000;
const M = 1_000_000;

const fable52: ModelPrice = { input: 8, output: 40, cacheReadMult: 0.025, contextWindow: M, fast: { input: 16, output: 80 } };
const fable51: ModelPrice = { input: 10, output: 50, cacheReadMult: 0.025, contextWindow: M };
const fable5: ModelPrice = { input: 10, output: 50, cacheReadMult: 0.1, contextWindow: M };
const opus56: ModelPrice = { input: 4, output: 20, cacheReadMult: 0.05, contextWindow: M, fast: { input: 8, output: 40 } };
const opus5: ModelPrice = { input: 5, output: 25, cacheReadMult: 0.1, contextWindow: M, fast: { input: 10, output: 50 } };
const opus4x: ModelPrice = { input: 5, output: 25, cacheReadMult: 0.1, contextWindow: M };
const sonnet56: ModelPrice = { input: 2, output: 10, cacheReadMult: 0.05, contextWindow: M };

const MODELS: Record<string, ModelPrice> = {
  'claude-fable-5-2': fable52,
  'claude-mythos-5-2': fable52,
  'claude-fable-5-1': fable51,
  'claude-mythos-5-1': fable51,
  'claude-fable-5': fable5,
  'claude-mythos-5': fable5,
  'claude-opus-5-6': opus56,
  'claude-opus-5-5': opus56,
  'claude-opus-5': opus5,
  'claude-opus-4-8': opus4x,
  'claude-opus-4-7': opus4x,
  'claude-opus-4-6': opus4x,
  'claude-sonnet-5-6': sonnet56,
  'claude-sonnet-5-5': sonnet56,
  'claude-sonnet-5': { input: 2, output: 10, cacheReadMult: 0.1, contextWindow: M },
  'claude-sonnet-4-6': { input: 3, output: 15, cacheReadMult: 0.1, contextWindow: M },
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheReadMult: 0.1, contextWindow: M, long: { above: 100_000, input: 0.5, output: 2.5 } },
  'claude-haiku-4-5': { input: 1, output: 5, cacheReadMult: 0.1, contextWindow: 200_000 },
};

/** Exact ids only (after dropping a `[1m]`-style tag or a date suffix): a near match would be a guess. */
function lookup(model: string | null | undefined): ModelPrice | null {
  if (!model) return null;
  const id = model.toLowerCase().replace(/\[[^\]]*\]$/, '').replace(/-\d{8}$/, '');
  return MODELS[id] ?? null;
}

/** API-equivalent cost of one response in USD, or null when the model has no price entry. */
export function costOfCall(model: string | null | undefined, u: CallUsage): number | null {
  const p = lookup(model);
  if (!p) return null;
  const prompt = u.input + u.cacheRead + u.cacheWrite5m + u.cacheWrite1h;
  let inPrice = p.input;
  let outPrice = p.output;
  if (u.fast && p.fast) {
    inPrice = p.fast.input;
    outPrice = p.fast.output;
  } else if (p.long && prompt > p.long.above) {
    inPrice = p.long.input;
    outPrice = p.long.output;
  }
  const tokenUsd =
    (u.input * inPrice +
      u.cacheRead * inPrice * p.cacheReadMult +
      u.cacheWrite5m * inPrice * CACHE_WRITE_5M_MULT +
      u.cacheWrite1h * inPrice * CACHE_WRITE_1H_MULT +
      u.output * outPrice) /
    M;
  return tokenUsd * (u.geoUs ? GEO_US_MULT : 1) + u.webSearches * WEB_SEARCH_USD;
}

/** What Gemini CLI itself assumes (tokenLimits.ts in 0.50): the same window for every Gemini model. */
const GEMINI_WINDOW = 1_048_576;

export function contextWindowOf(model: string | null | undefined): number | null {
  return lookup(model)?.contextWindow ?? (model?.startsWith('gemini-') ? GEMINI_WINDOW : null);
}
