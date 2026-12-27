import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { GeminiSource } from '../src/gemini/source.ts';
import { inLanguage, localized } from '../src/language.ts';
import { Monitor, type Transition } from '../src/monitor.ts';

// Synthetic records in the shape Gemini CLI 0.50 writes.

const T0 = Date.parse('2026-12-26T10:00:00.000Z');
const at = (seconds: number) => new Date(T0 + seconds * 1000).toISOString();
const line = (body: object) => `${JSON.stringify(body)}\n`;

const head = (sessionId = 'abc-123', s = 0) => line({ sessionId, projectHash: 'f'.repeat(64), startTime: at(s), lastUpdated: at(s), kind: 'main' });
const message = (s: number, id: string, type: string, content: unknown, extra: object = {}) => line({ id, timestamp: at(s), type, content, ...extra }) + line({ $set: { lastUpdated: at(s) } });
const person = (s: number, id: string, text: string) => message(s, id, 'user', [{ text }]);
const model = (s: number, id: string, text: string, extra: object = {}) => message(s, id, 'gemini', text, { model: 'gemini-3.5-flash', thoughts: [], tokens: null, ...extra });
const toolDone = (s: number, id: string) => message(s, id, 'user', [{ functionResponse: { id: 'call', name: 'run_shell_command', response: {} } }]);
const tokens = (input: number, cached: number, output: number, thoughts: number) => ({ input, output, cached, thoughts, tool: 0, total: input + output + thoughts });
const SETUP = person(1, 'ctx', '<session_context>\nThis is the Gemini CLI.\n</session_context>');

function harness(t: TestContext, content: string, name = 'session-2026-12-26T10-00-abc') {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'idem-gemini-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const project = path.join(home, 'tmp', 'my-app');
  const chats = path.join(project, 'chats');
  fs.mkdirSync(chats, { recursive: true });
  const folder = path.join(home, 'My_App');
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(project, '.project_root'), process.platform === 'win32' ? folder.toLowerCase() : folder);
  const file = path.join(chats, `${name}.jsonl`);
  const world = { now: T0 };
  const monitor = new Monitor([new GeminiSource({ home, quietMs: 30 * 60_000 })], { listIntervalMs: 5_000, tailIntervalMs: 1_000, quotaIntervalMs: 0, now: () => world.now });
  const transitions: Transition[] = [];
  monitor.on('transition', change => transitions.push(change));
  const step = async (seconds: number, more = '') => {
    world.now = T0 + seconds * 1000;
    fs.appendFileSync(file, more);
    if (more) fs.utimesSync(file, world.now / 1000, world.now / 1000);
    await monitor.refreshNow();
    return monitor.snapshot().sessions[0];
  };
  fs.writeFileSync(file, content);
  fs.utimesSync(file, T0 / 1000, T0 / 1000);
  return { chats, monitor, transitions, step };
}

test('a session in which nobody has asked for anything is not shown', async t => {
  const { step } = harness(t, head() + SETUP);
  assert.equal(await step(5), undefined);
  assert.equal(await step(8, person(7, 'cmd', '/help')), undefined, 'a slash command is not a request');
  const asked = await step(11, person(10, 'p1', 'hello there'));
  assert.deepEqual([asked?.key, asked?.agent, asked?.name], ['gemini:my-app/session-2026-12-26T10-00-abc', 'gemini', 'hello there']);
  assert.equal(asked?.project, 'My_App', 'spelled as on disk, not in the lower case Gemini records');
});

test('a turn with a tool call, from request to reply', async t => {
  const { step, transitions } = harness(t, head() + SETUP + person(10, 'p1', 'run the tests'));
  const thinking = await step(11);
  assert.deepEqual([thinking?.status, thinking?.statusSince, thinking?.note], ['busy', T0 + 10_000, null]);

  const running = await step(16, model(15, 'g1', '', { tokens: tokens(12_000, 0, 20, 100) }));
  assert.deepEqual([running?.status, running?.note], ['busy', localized('Đang chạy tool, hoặc chờ bạn duyệt quyền', 'Running a tool, or waiting for your permission')]);

  const call = { id: 'call', name: 'run_shell_command', status: 'success' };
  const back = await step(41, model(15, 'g1', '', { tokens: tokens(12_000, 0, 20, 100), toolCalls: [call] }) + toolDone(40, 'r1'));
  assert.deepEqual([back?.status, back?.note, back?.toolCalls, back?.prompts], ['busy', null, 1, 1]);

  const replied = model(50, 'g2', 'All tests pass.', { tokens: tokens(13_000, 12_000, 30, 0) });
  assert.equal((await step(51, replied))?.status, 'busy', 'a tool call may still follow');
  const done = await step(59);
  assert.deepEqual([done?.status, done?.statusSince, done?.lastReply], ['idle', T0 + 50_000, 'All tests pass.']);
  assert.deepEqual(done?.usage.tokens, { input: 13_000, output: 150, cacheRead: 12_000, cacheWrite5m: 0, cacheWrite1h: 0 }, 'a message written twice counts once');
  assert.deepEqual([done?.usage.apiCalls, done?.contextTokens, done?.contextWindow], [2, 13_000, 1_048_576]);
  assert.deepEqual(transitions.map(c => [c.from, c.to]), [['busy', 'idle']]);
});

test('an error or a cancelled request ends the turn; other notices do not', async t => {
  const { step } = harness(t, head() + person(1, 'p1', 'go'));
  assert.equal((await step(3, message(2, 'i1', 'info', 'Update available')))?.status, 'busy');
  const failed = await step(5, message(4, 'e1', 'error', '[API Error: 400]'));
  assert.deepEqual([failed?.status, failed?.lastReply], ['idle', localized('Dừng: [API Error: 400]', 'Stopped: [API Error: 400]')]);
  assert.equal((await step(7, person(6, 'p2', 'again')))?.status, 'busy');
  assert.equal((await step(9, message(8, 'i2', 'info', 'Request cancelled.')))?.status, 'idle');
});

test('silence in the middle of a turn: unknown first, then off the board', async t => {
  const { step, monitor } = harness(t, head() + person(1, 'p1', 'go'));
  assert.equal((await step(300))?.status, 'busy');
  const silent = await step(700);
  assert.equal(silent?.status, 'unknown');
  assert.match(inLanguage(silent?.note ?? '', 'en'), /your permission/);
  await step(31 * 60);
  assert.equal(monitor.snapshot().sessions.length, 0);
});

test('rewinding and compressing change the conversation, not what was used', async t => {
  const first = head() + person(1, 'p1', 'one') + model(2, 'g1', 'First.', { tokens: tokens(100, 0, 10, 0) }) + person(3, 'p2', 'two') + model(4, 'g2', 'Second.', { tokens: tokens(200, 0, 20, 0) });
  const { step } = harness(t, first);
  assert.equal((await step(20))?.lastReply, 'Second.');
  const rewound = await step(21, line({ $rewindTo: 'p2' }));
  assert.deepEqual([rewound?.lastPrompt, rewound?.lastReply, rewound?.prompts, rewound?.usage.tokens.output], ['one', 'First.', 1, 30]);
  const kept = [{ id: 's1', timestamp: at(22), type: 'user', content: [{ text: 'summary so far' }] }, { id: 'g1', timestamp: at(2), type: 'gemini', content: [{ text: 'First.' }], tokens: tokens(100, 0, 10, 0), model: 'gemini-3.5-flash' }];
  const compressed = await step(40, line({ $set: { messages: kept, summary: 'Counting to two' } }));
  assert.deepEqual([compressed?.prompts, compressed?.usage.tokens.output, compressed?.name], [1, 30, 'Counting to two']);
});

test('subagents are counted with the session that started them', async t => {
  const { chats, step } = harness(t, head('abc-123') + person(1, 'p1', 'go') + model(2, 'g1', ''));
  fs.mkdirSync(path.join(chats, 'abc-123'));
  const sub = path.join(chats, 'abc-123', 'sub-1.jsonl');
  fs.writeFileSync(sub, line({ sessionId: 'sub-1', projectHash: 'f', startTime: at(2), lastUpdated: at(2), kind: 'subagent' }) + person(3, 'sp', 'look for the bug') + model(4, 'sg', '', { tokens: tokens(500, 0, 50, 0) }));
  const view = await step(8);
  assert.equal(view?.subagentUsage.tokens.output, 50);
  assert.deepEqual(view?.subagents.map(s => [s.id, s.description, s.state]), [['sub-1', 'look for the bug', 'running']]);
});

test('a session of the VS Code extension is named as such', async t => {
  const { step } = harness(t, head('a2a-server') + person(1, 'p1', 'go'), 'session-2026-12-26T10-00-a2a-serv');
  assert.equal((await step(2))?.entrypoint, 'gemini-vscode');
});
