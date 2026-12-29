import assert from 'node:assert/strict';
import { test } from 'node:test';

// The page's scripts look up the language as they load.
Object.assign(globalThis, { localStorage: { getItem: () => null }, document: { documentElement: { lang: 'en' } } });
// @ts-expect-error the page's scripts have no type declarations
const { byUrgency } = await import('../public/common.js');

const session = (key: string, status: string, statusSince: number | null, over = {}) => ({ key, status, statusSince, prompts: 1, lastPrompt: null, lastActivityAt: null, ...over });
const order = (...sessions: object[]) => byUrgency(sessions).map((s: { key: string }) => s.key);

test('the session that finished last comes first among the finished ones', () => {
  assert.deepEqual(order(session('yesterday', 'idle', 100), session('just now', 'idle', 900), session('this morning', 'idle', 500)), ['just now', 'this morning', 'yesterday']);
});

test('sessions that need the user and those at work stay on top, in the order they were opened', () => {
  const sessions = [session('done', 'idle', 900), session('busy 1', 'busy', 100), session('waiting 1', 'waiting', 100), session('busy 2', 'busy', 800), session('waiting 2', 'waiting', 800)];
  assert.deepEqual(order(...sessions), ['waiting 1', 'waiting 2', 'busy 1', 'busy 2', 'done']);
});

test('a session without a task yet does not push a finished one down', () => {
  assert.deepEqual(order(session('new', 'idle', 900, { prompts: 0 }), session('done', 'idle', 100)), ['done', 'new']);
});

test('a finished session that does not tell since when goes by its last activity', () => {
  assert.deepEqual(order(session('early', 'idle', 300), session('untold', 'idle', null, { lastActivityAt: 500 }), session('late', 'idle', 700)), ['late', 'untold', 'early']);
});
