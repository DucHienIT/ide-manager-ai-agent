import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { TranscriptTail, toCallUsage, toolHint } from '../src/claude/transcript.ts';

// Synthetic records in the shape Claude Code 2.1.3xx writes: one line per content block,
// every line of a response repeating the same message id and usage.

const USAGE = {
  input_tokens: 2,
  output_tokens: 4,
  cache_read_input_tokens: 17815,
  cache_creation_input_tokens: 16681,
  cache_creation: { ephemeral_1h_input_tokens: 16681, ephemeral_5m_input_tokens: 0 },
  speed: 'standard',
  inference_geo: 'global',
};

interface LineOptions {
  model?: string;
  usage?: object;
  stop?: string;
  sidechain?: boolean;
  at?: string;
}

function assistant(id: string, block: object, o: LineOptions = {}): string {
  return JSON.stringify({
    type: 'assistant',
    isSidechain: o.sidechain ?? false,
    timestamp: o.at ?? '2026-12-26T07:00:00.000Z',
    message: { id, role: 'assistant', model: o.model ?? 'claude-haiku-5-5', content: [block], stop_reason: o.stop ?? 'tool_use', usage: o.usage ?? USAGE },
  });
}

const toolUse = (id: string, name: string, input: object) => ({ type: 'tool_use', id, name, input });
const toolResult = (id: string) => JSON.stringify({ type: 'user', timestamp: '2026-12-26T07:00:05.000Z', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: 'ok' }] } });
const human = (text: string) => JSON.stringify({ type: 'user', timestamp: '2026-12-26T06:59:00.000Z', message: { role: 'user', content: text } });

function tempFile(t: TestContext): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'idem-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, 'session.jsonl');
}

const write = (file: string, lines: string[]) => fs.writeFileSync(file, lines.map(l => `${l}\n`).join(''));
const append = (file: string, text: string) => fs.appendFileSync(file, text);

test('one API response written as several lines is counted once', async t => {
  const file = tempFile(t);
  write(file, [
    assistant('msg_1', { type: 'thinking', thinking: '' }),
    assistant('msg_1', { type: 'text', text: 'Looking at the file.' }),
    assistant('msg_1', toolUse('toolu_1', 'Read', { file_path: 'D:\\Work\\app\\main.ts' })),
  ]);
  const tail = new TranscriptTail(file);
  assert.equal(await tail.poll(), true);

  const { summary } = tail.state.usage;
  assert.equal(summary.apiCalls, 1);
  assert.deepEqual(summary.tokens, { input: 2, output: 4, cacheRead: 17815, cacheWrite5m: 0, cacheWrite1h: 16681 });
  // The same figure Claude Code itself reported for this exact usage on claude-haiku-5-5.
  assert.ok(Math.abs(summary.costUsd - 0.00351655) < 1e-12);
  assert.equal(tail.state.contextTokens, 2 + 17815 + 16681);
  assert.equal(tail.state.model, 'claude-haiku-5-5');
  assert.equal(tail.state.toolCalls, 1);
});

test('only what was appended is read, and a half-written line waits for its newline', async t => {
  const file = tempFile(t);
  write(file, [assistant('msg_1', { type: 'text', text: 'one' })]);
  const tail = new TranscriptTail(file);
  await tail.poll();
  assert.equal(await tail.poll(), false, 'nothing new');

  const next = assistant('msg_2', { type: 'text', text: 'two' }, { stop: 'end_turn' });
  append(file, next.slice(0, 40));
  await tail.poll();
  assert.equal(tail.state.usage.summary.apiCalls, 1, 'partial line is not applied');
  assert.equal(tail.state.unparsedLines, 0, 'and is not reported as broken');

  append(file, `${next.slice(40)}\n`);
  await tail.poll();
  assert.equal(tail.state.usage.summary.apiCalls, 2);
  assert.equal(tail.state.lastReply, 'two');
});

test('a file that shrank is read again from the start', async t => {
  const file = tempFile(t);
  write(file, [assistant('msg_1', { type: 'text', text: 'one' }), assistant('msg_2', { type: 'text', text: 'two' })]);
  const tail = new TranscriptTail(file);
  await tail.poll();
  assert.equal(tail.state.usage.summary.apiCalls, 2);

  write(file, [assistant('msg_9', { type: 'text', text: 'fresh' })]);
  await tail.poll();
  assert.equal(tail.state.usage.summary.apiCalls, 1);
  assert.equal(tail.state.lastReply, 'fresh');
});

test('tool calls stay pending until their result arrives', async t => {
  const file = tempFile(t);
  write(file, [
    human('fix the build'),
    assistant('msg_1', toolUse('toolu_a', 'Bash', { command: 'npm test', description: 'Run the tests' })),
    assistant('msg_1', toolUse('toolu_b', 'Grep', { pattern: 'TODO' }), { at: '2026-12-26T07:00:01.000Z' }),
  ]);
  const tail = new TranscriptTail(file);
  await tail.poll();
  assert.deepEqual(
    tail.activeTools().map(a => [a.name, a.hint]),
    [
      ['Grep', 'TODO'],
      ['Bash', 'Run the tests'],
    ],
  );
  assert.equal(tail.state.prompts, 1);

  append(file, `${toolResult('toolu_a')}\n`);
  await tail.poll();
  assert.deepEqual(tail.activeTools().map(a => a.name), ['Grep']);

  append(file, `${assistant('msg_2', { type: 'text', text: 'Done.' }, { stop: 'end_turn' })}\n`);
  await tail.poll();
  assert.deepEqual(tail.activeTools(), [], 'the end of a turn leaves nothing running');
  assert.equal(tail.state.toolCalls, 2);
});

test('subagent messages stored inline are kept apart from the main conversation', async t => {
  const file = tempFile(t);
  write(file, [
    assistant('msg_main', { type: 'text', text: 'main' }, { model: 'claude-fable-5-2' }),
    assistant('msg_side', { type: 'text', text: 'side' }, { model: 'claude-haiku-5-5', sidechain: true }),
  ]);
  const tail = new TranscriptTail(file);
  await tail.poll();
  assert.equal(tail.state.usage.summary.apiCalls, 1);
  assert.equal(tail.state.inlineSidechain.summary.apiCalls, 1);
  assert.equal(tail.state.model, 'claude-fable-5-2', 'a subagent does not change the session model');
  assert.equal(tail.state.lastReply, 'main');

  const own = new TranscriptTail(file, { subagent: true });
  await own.poll();
  assert.equal(own.state.usage.summary.apiCalls, 2, "in a subagent's own file every record counts");
});

test('prompt, title and unknown records', async t => {
  const file = tempFile(t);
  write(file, [
    human('first request'),
    JSON.stringify({ type: 'ai-title', aiTitle: 'Build fixes' }),
    '{"type":"api-request-blob","hash":"x","message":"not even valid json',
    JSON.stringify({ type: 'something-new-in-a-later-release', payload: 1 }),
    'this line is not json',
  ]);
  const tail = new TranscriptTail(file);
  await tail.poll();
  assert.equal(tail.lastPrompt, 'first request', 'falls back to the last human message');
  assert.equal(tail.state.title, 'Build fixes');
  assert.equal(tail.state.unparsedLines, 1, 'the skipped bulky record is never parsed; the stray line is counted');

  append(file, `${JSON.stringify({ type: 'last-prompt', lastPrompt: 'second request' })}\n`);
  await tail.poll();
  assert.equal(tail.lastPrompt, 'second request');
});

test('a response reported again with different usage replaces the earlier figures', async t => {
  const file = tempFile(t);
  const partial = { ...USAGE, output_tokens: 1 };
  write(file, [assistant('msg_1', { type: 'text', text: 'a' }, { usage: partial }), assistant('msg_1', { type: 'text', text: 'b' }, { usage: USAGE })]);
  const tail = new TranscriptTail(file);
  await tail.poll();
  assert.equal(tail.state.usage.summary.apiCalls, 1);
  assert.equal(tail.state.usage.summary.tokens.output, 4);
});

test('calls on a model without a price are counted but not priced', async t => {
  const file = tempFile(t);
  write(file, [assistant('msg_1', { type: 'text', text: 'a' }, { model: 'claude-future-9' }), assistant('msg_2', { type: 'text', text: 'b' }, { model: '<synthetic>' })]);
  const tail = new TranscriptTail(file);
  await tail.poll();
  assert.equal(tail.state.usage.summary.apiCalls, 1, 'synthetic messages are not API calls');
  assert.equal(tail.state.usage.summary.unpricedCalls, 1);
  assert.equal(tail.state.usage.summary.costUsd, 0);
});

test('cache writes without a per-TTL split are counted at the 5-minute rate', () => {
  const u = toCallUsage({ input_tokens: 10, output_tokens: 5, cache_creation_input_tokens: 300 });
  assert.equal(u.cacheWrite5m, 300);
  assert.equal(u.cacheWrite1h, 0);
  const mixed = toCallUsage({ cache_creation_input_tokens: 300, cache_creation: { ephemeral_1h_input_tokens: 100, ephemeral_5m_input_tokens: 200 } });
  assert.deepEqual([mixed.cacheWrite5m, mixed.cacheWrite1h], [200, 100]);
});

test('tool hints', () => {
  assert.equal(toolHint('Edit', { file_path: 'D:\\Work\\app\\src\\main.ts' }), 'main.ts');
  assert.equal(toolHint('Bash', { command: 'npm   run\nbuild' }), 'npm run build');
  assert.equal(toolHint('WebFetch', { url: 'https://example.com/a/b?c=1' }), 'example.com');
  assert.equal(toolHint('Agent', { description: 'Review the diff', prompt: 'long…' }), 'Review the diff');
  assert.equal(toolHint('TaskStop', { task_id: 'x' }), null);
  assert.equal(toolHint('Read', 'not an object'), null);
});
