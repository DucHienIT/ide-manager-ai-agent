import assert from 'node:assert/strict';
import { test } from 'node:test';
import { contextWindowOf, costOfCall, type CallUsage } from '../src/pricing.ts';

const usage = (u: Partial<CallUsage>): CallUsage => ({ input: 0, output: 0, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0, fast: false, geoUs: false, webSearches: 0, ...u });
const near = (actual: number | null, expected: number) => assert.ok(actual !== null && Math.abs(actual - expected) < 1e-9, `${actual} ≉ ${expected}`);

test('matches the cost Claude Code reported for a real call', () => {
  // `claude -p` on claude-haiku-5-5, 2026-12-26: total_cost_usd 0.0035165500000000007
  near(costOfCall('claude-haiku-5-5', usage({ input: 2, output: 4, cacheRead: 17815, cacheWrite1h: 16681 })), 0.00351655);
});

test('cache reads use the per-model multiplier', () => {
  near(costOfCall('claude-fable-5-2', usage({ cacheRead: 1_000_000 })), 0.2);
  near(costOfCall('claude-opus-5-6', usage({ cacheRead: 1_000_000 })), 0.2);
  near(costOfCall('claude-sonnet-5-6', usage({ cacheRead: 1_000_000 })), 0.1);
  near(costOfCall('claude-sonnet-5', usage({ cacheRead: 1_000_000 })), 0.2);
});

test('cache writes cost 1.25x (5 minutes) and 2x (1 hour) the input price', () => {
  near(costOfCall('claude-fable-5-2', usage({ cacheWrite5m: 1_000_000 })), 10);
  near(costOfCall('claude-fable-5-2', usage({ cacheWrite1h: 1_000_000 })), 16);
  near(costOfCall('claude-fable-5-2', usage({ input: 1_000_000, output: 1_000_000 })), 48);
});

test('Haiku 5.5 switches to its higher prices past a 100k-token prompt', () => {
  near(costOfCall('claude-haiku-5-5', usage({ input: 100_000, output: 1000 })), 0.01 + 0.0005);
  near(costOfCall('claude-haiku-5-5', usage({ input: 1, cacheRead: 100_000, output: 1000 })), (1 * 0.5 + 100_000 * 0.05 + 1000 * 2.5) / 1e6);
});

test('fast mode, US-only inference and web searches', () => {
  near(costOfCall('claude-fable-5-2', usage({ input: 1_000_000, fast: true })), 16);
  near(costOfCall('claude-sonnet-5-6', usage({ input: 1_000_000, fast: true })), 2);
  near(costOfCall('claude-opus-5-6', usage({ output: 1_000_000, geoUs: true })), 22);
  near(costOfCall('claude-opus-5-6', usage({ webSearches: 3 })), 0.03);
});

test('model ids', () => {
  assert.equal(costOfCall('claude-unknown-1', usage({ input: 10 })), null, 'no guessing for unknown models');
  assert.equal(costOfCall(null, usage({ input: 10 })), null);
  near(costOfCall('claude-fable-5-2[1m]', usage({ input: 1_000_000 })), 8);
  near(costOfCall('claude-haiku-4-5-20251001', usage({ input: 1_000_000 })), 1);
  assert.equal(contextWindowOf('claude-fable-5-2'), 1_000_000);
  assert.equal(contextWindowOf('claude-haiku-4-5'), 200_000);
  assert.equal(contextWindowOf('claude-unknown-1'), null);
});
