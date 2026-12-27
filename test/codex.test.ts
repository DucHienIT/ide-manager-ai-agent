import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { parseMeta, readOpenThreads } from '../src/codex/files.ts';
import { LimitBook } from '../src/codex/limits.ts';
import { codexToolHint, promptText, RolloutTail } from '../src/codex/rollout.ts';
import { CodexSource } from '../src/codex/source.ts';
import { inLanguage, localized } from '../src/language.ts';
import { Monitor, type Transition } from '../src/monitor.ts';

// Synthetic records in the shape Codex 0.180 writes.

const T0 = Date.parse('2026-12-26T10:00:00.000Z');
const at = (seconds: number) => new Date(T0 + seconds * 1000).toISOString();
const record = (seconds: number, type: string, payload: object) => `${JSON.stringify({ timestamp: at(seconds), ordinal: seconds, type, payload })}\n`;
const event = (seconds: number, payload: object) => record(seconds, 'event_msg', payload);
const item = (seconds: number, body: object) => event(seconds, { type: 'item_completed', thread_id: 't', turn_id: 'u', item: body });

const started = (s: number) => event(s, { type: 'task_started', turn_id: 'u', model_context_window: 258_400 });
const completed = (s: number, extra: object = {}) => event(s, { type: 'task_complete', turn_id: 'u', ...extra });
const person = (s: number, text: string) => item(s, { type: 'UserMessage', id: 'm', content: [{ type: 'text', text }] });
const says = (s: number, text: string, extra: object = {}) => item(s, { type: 'AgentMessage', id: 'a', content: [{ type: 'Text', text }], phase: 'commentary', ...extra });
const call = (s: number, id: string, name: string, args: object) => record(s, 'response_item', { type: 'function_call', name, arguments: JSON.stringify(args), call_id: id });
const result = (s: number, id: string) => record(s, 'response_item', { type: 'function_call_output', call_id: id, output: 'ok' });
const usage = (input: number, cached: number, output: number) => ({ input_tokens: input, cached_input_tokens: cached, cache_write_input_tokens: 0, output_tokens: output, reasoning_output_tokens: 0, total_tokens: input + output });
const response = (s: number, id: string, u: object) => record(s, 'token_usage_record', { response_id: id, model: 'gpt-6.3-astra', usage: u });
const tokenCount = (s: number, last: object, total: object, limits: object | null = null) => event(s, { type: 'token_count', info: { last_token_usage: last, total_token_usage: total, model_context_window: 258_400 }, rate_limits: limits });
const meta = (id: string, extra: object = {}) => record(0, 'session_meta', { id, session_id: id, timestamp: at(0), cwd: 'D:\\Work\\app', originator: 'Codex Desktop', cli_version: '0.180.0', source: 'vscode', base_instructions: { text: 'x'.repeat(200_000) }, ...extra });

const ROOT = '01a2b1ce-1365-7560-9669-85a712d4c9c2';
const REVIEWER = '01a2b1cf-df58-75e2-a0fb-a2e3166b4573';
const SUBAGENT = '01a2b1d0-0000-7000-8000-000000000001';
const NESTED = '01a2b1d1-0000-7000-8000-000000000002';

function tempDir(t: TestContext): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'idem-codex-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  return dir;
}

function rollout(home: string, id: string, minute: string, ...lines: string[]): string {
  const dir = path.join(home, 'sessions', '2026', '12', '26');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `rollout-2026-12-26T17-${minute}-00-${id}.jsonl`);
  fs.writeFileSync(file, lines.join(''));
  return file;
}

async function readAll(t: TestContext, ...lines: string[]): Promise<RolloutTail> {
  const file = path.join(tempDir(t), 'rollout.jsonl');
  fs.writeFileSync(file, lines.join(''));
  const tail = new RolloutTail(file, new LimitBook());
  await tail.poll();
  return tail;
}

/** One open thread in a made-up Codex home, followed by a real monitor. */
function harness(t: TestContext, ...lines: string[]) {
  const home = tempDir(t);
  const file = rollout(home, ROOT, '00', meta(ROOT), ...lines);
  const world = { now: T0, open: new Map([[ROOT, T0 - 60_000]]) as Map<string, number> | null };
  const monitor = new Monitor([new CodexSource(home, () => world.open)], { listIntervalMs: 5_000, tailIntervalMs: 1_000, quotaIntervalMs: 0, now: () => world.now });
  const transitions: Transition[] = [];
  monitor.on('transition', change => transitions.push(change));
  const step = async (seconds: number, ...more: string[]) => {
    world.now = T0 + seconds * 1000;
    fs.appendFileSync(file, more.join(''));
    await monitor.refreshNow();
    return monitor.snapshot().sessions[0];
  };
  return { home, world, monitor, transitions, step };
}

test('a turn from request to reply', async t => {
  const { step, transitions, monitor } = harness(t);
  const fresh = await step(1);
  assert.deepEqual([fresh?.key, fresh?.agent, fresh?.status, fresh?.project], [`codex:${ROOT}`, 'codex', 'idle', 'app']);

  const busy = await step(12, started(10), person(10, 'fix the build'), call(11, 'c1', 'shell_command', { command: 'npm test' }));
  assert.deepEqual([busy?.status, busy?.statusSince, busy?.lastPrompt], ['busy', T0 + 10_000, 'fix the build']);
  assert.deepEqual(busy?.activeTools, [{ name: 'shell_command', hint: 'npm test', startedAt: T0 + 11_000 }]);

  const done = await step(72, result(60, 'c1'), says(69, 'All green.'), completed(70));
  assert.deepEqual([done?.status, done?.statusSince, done?.lastReply, done?.activeTools], ['idle', T0 + 70_000, 'All green.', []]);
  assert.deepEqual(transitions.map(c => [c.from, c.to, c.busyForMs]), [['idle', 'busy', null], ['busy', 'idle', 62_000]]);
  assert.deepEqual(monitor.snapshot().agents, ['codex']);
});

test('a question that stops the turn is waiting for the person until it is answered', async t => {
  const { step } = harness(t, started(1), person(1, 'go'), call(5, 'q', 'request_user_input', { questions: [{ id: 'x', question: 'Which database?' }] }));
  const asking = await step(6);
  assert.deepEqual([asking?.status, asking?.statusSince, asking?.waitingLabel, asking?.note], ['waiting', T0 + 5_000, localized('chờ bạn trả lời', 'needs your answer'), 'Which database?']);
  assert.equal((await step(9, result(8, 'q')))?.status, 'busy');
});

test('a question asked in passing is waiting at once, and still is when the turn ends', async t => {
  const ask = says(5, 'Keep the hand?\n- Yes\n- No', { questions: [{ title: 'Keep the hand?', options: ['Yes', 'No'] }], delivery: 'async' });
  const { step } = harness(t, started(1), person(1, 'go'), ask);
  const working = await step(6);
  assert.deepEqual([working?.status, working?.statusSince, working?.note], ['waiting', T0 + 5_000, localized('Keep the hand? (Codex vẫn đang làm tiếp)', 'Keep the hand? (Codex is still working)')]);
  const over = await step(21, says(19, 'The rest is done.'), completed(20));
  assert.deepEqual([over?.status, over?.statusSince, over?.note], ['waiting', T0 + 5_000, 'Keep the hand?']);

  const reply = '<send_user_message_question_reply>\n[{"questionItemId":"q","question":"Keep the hand?","answer":"Yes"}]\n</send_user_message_question_reply>';
  const answered = await step(31, started(30), person(30, reply));
  assert.deepEqual([answered?.status, answered?.lastPrompt], ['busy', localized('Trả lời: Yes', 'Answer: Yes')]);
});

test('a turn cut off by a crash is not still running when the thread is opened again', async t => {
  const { world, step } = harness(t, started(1), person(1, 'go'), says(4, 'Looking.'));
  assert.equal((await step(5))?.status, 'busy');
  world.open = new Map();
  assert.equal(await step(10), undefined, 'a closed thread leaves the board at once');
  world.open = new Map([[ROOT, T0 + 100_000]]);
  assert.equal((await step(101))?.status, 'idle');
  assert.equal((await step(111, started(110)))?.status, 'busy');
});

test('a failed turn shows why', async t => {
  const { step } = harness(t, started(1), completed(3, { error: { message: 'You’ve hit your usage limit.' } }));
  assert.deepEqual((await step(4))?.lastReply, localized('Lỗi: You’ve hit your usage limit.', 'Error: You’ve hit your usage limit.'));
});

test('a command that needs permission is only a hint, and only when the person is the one asked', async t => {
  const settings = (reviewer: string) => record(1, 'turn_context', { model: 'gpt-6.3-astra', approval_policy: 'on-request', approvals_reviewer: reviewer });
  const risky = call(2, 'c1', 'exec_command', { cmd: 'git push', sandbox_permissions: 'require_escalated' });
  const byPerson = harness(t, started(1), settings('user'), risky);
  assert.equal((await byPerson.step(3))?.note, null, 'not at once: it may just have been allowed');
  const later = await byPerson.step(8);
  assert.deepEqual([later?.status, later?.note], ['busy', localized('có thể đang chờ bạn duyệt quyền', 'may be waiting for your permission')]);
  const byReviewer = harness(t, started(1), settings('auto_review'), risky);
  assert.equal((await byReviewer.step(8))?.note, null);
});

test('threads working for another one are part of it, and unrelated ones are left out', async t => {
  const { home, step, monitor } = harness(t, started(1), response(2, 'r1', usage(100, 0, 10)));
  rollout(home, REVIEWER, '01', meta(REVIEWER, { parent_thread_id: ROOT, source: { subagent: { other: 'guardian' } } }), started(3), response(4, 'g1', usage(50, 0, 5)));
  rollout(home, SUBAGENT, '02', meta(SUBAGENT, { source: { subagent: { thread_spawn: { parent_thread_id: ROOT, depth: 1, agent_nickname: null } } }, agent_nickname: 'Euler' }), started(3), person(3, 'check the tests'), response(4, 's1', usage(1_000, 0, 100)));
  rollout(home, NESTED, '03', meta(NESTED, { parent_thread_id: SUBAGENT, source: { subagent: 'review' } }), started(3), completed(4), response(4, 'n1', usage(10, 0, 1)));
  const view = await step(6);
  assert.equal(monitor.snapshot().sessions.length, 1);
  assert.equal(view?.usage.tokens.output, 10);
  assert.equal(view?.subagentUsage.tokens.output, 106);
  assert.deepEqual(
    view?.subagents.map(a => [a.type, a.description, a.state]),
    [
      ['Euler', 'check the tests', 'running'],
      ['review', null, 'finished'],
      ['guardian', localized('Tự động duyệt lệnh', 'Automatic command approval'), 'finished'],
    ],
  );
});

test('tokens: the cached part is not counted twice, nor is a response', async t => {
  const tail = await readAll(
    t,
    response(1, 'r1', usage(16_000, 0, 200)),
    tokenCount(1, usage(16_000, 0, 200), usage(16_000, 0, 200)),
    response(2, 'r2', usage(17_000, 15_000, 300)),
    response(2, 'r2', usage(17_000, 15_000, 300)),
    tokenCount(2, usage(17_000, 15_000, 300), usage(33_000, 15_000, 500)),
  );
  assert.deepEqual(tail.usage.tokens, { input: 18_000, output: 500, cacheRead: 15_000, cacheWrite5m: 0, cacheWrite1h: 0 });
  assert.equal(tail.usage.apiCalls, 2);
  assert.deepEqual([tail.state.contextTokens, tail.state.contextWindow], [17_000, 258_400]);
});

test('tokens: older logs have only running totals', async t => {
  const total = usage(33_000, 15_000, 500);
  const tail = await readAll(t, tokenCount(1, usage(16_000, 0, 200), usage(16_000, 0, 200)), tokenCount(2, usage(17_000, 15_000, 300), total), tokenCount(3, usage(17_000, 15_000, 300), total));
  assert.deepEqual([tail.usage.tokens.input, tail.usage.tokens.cacheRead, tail.usage.tokens.output, tail.usage.apiCalls], [18_000, 15_000, 500, 2]);
});

test('older logs name messages differently', async t => {
  const tail = await readAll(t, event(1, { type: 'turn_started' }), event(1, { type: 'user_message', message: 'hello' }), event(2, { type: 'agent_message', message: 'Hi.' }), event(3, { type: 'turn_aborted', reason: 'interrupted' }));
  assert.deepEqual([tail.state.lastPrompt, tail.state.lastReply, tail.state.prompts, tail.state.turnStartedAt], ['hello', 'Hi.', 1, null]);
});

test('limits: the latest figures count, until their period is over', () => {
  const book = new LimitBook();
  const window = (percent: number, minutes: number, resetSeconds: number) => ({ used_percent: percent, window_minutes: minutes, resets_at: T0 / 1000 + resetSeconds });
  const note = (seconds: number, limits: object) => book.note({ timestamp: at(seconds), payload: { type: 'token_count', rate_limits: limits } });
  assert.equal(book.view(T0), null);
  note(50, { limit_id: 'codex', primary: window(34, 300, 3_600), secondary: window(21, 10_080, 86_400) });
  note(10, { limit_id: 'codex', primary: window(12, 300, 3_600), secondary: null });
  note(60, { limit_id: 'premium', primary: null, secondary: null });
  const labels = (now: number) => book.view(now)?.limits.map(l => [l.label, l.percent, l.resetsAt]);
  const [session, week] = [localized('Phiên 5 giờ', '5-hour session'), localized('Tuần này', 'This week')];
  assert.deepEqual(labels(T0 + 60_000), [[session, 34, at(3_600)], [week, 21, at(86_400)]]);
  assert.equal(book.view(T0 + 60_000)?.fetchedAt, T0 + 50_000);
  assert.deepEqual(labels(T0 + 3_700_000), [[session, 0, null], [week, 21, at(86_400)]]);
  assert.equal(book.view(T0 + 8 * 86_400_000), null, 'a week later they say nothing');
});

test('limits are found in the logs when no thread is open', async t => {
  const home = tempDir(t);
  rollout(home, ROOT, '00', meta(ROOT), tokenCount(5, usage(1, 0, 1), usage(1, 0, 1), { limit_id: 'codex', primary: { used_percent: 7, window_minutes: 300, resets_at: T0 / 1000 + 900 } }), says(6, 'Done.'));
  const source = new CodexSource(home, () => new Map());
  await source.refreshQuota();
  assert.equal(source.quota(T0 + 10_000)?.limits[0]?.percent, 7);
});

test('what the app wraps around a request is taken off', () => {
  assert.equal(promptText('\n# Files mentioned by the user:\n\n## shot.png: C:/shot.png\n\n## My request:\nmake it blue\n'), 'make it blue');
  assert.equal(promptText('# Context from my IDE setup:\n\n## My request for Codex:\nrun it'), 'run it');
  assert.equal(promptText('plain'), 'plain');
  assert.equal(promptText('<send_user_message_question_reply>oops</send_user_message_question_reply>'), '<send_user_message_question_reply>oops</send_user_message_question_reply>');
});

test('tool hints', () => {
  assert.equal(codexToolHint('{"command":["pwsh.exe","-Command","git status"]}'), 'git status');
  assert.equal(codexToolHint('text(await tools.exec_command({cmd:"rg \\"Intro\\"\\n  src"}))'), 'rg "Intro" src');
  assert.equal(codexToolHint("store('sh',`async(cmd)=>{}`)\nawait eval(load('sh'))(`git diff --stat`)"), 'git diff --stat');
  assert.deepEqual(codexToolHint('*** Begin Patch\n*** Update File: src/app/main.ts\n@@\n*** Add File: b.ts\n'), localized('sửa main.ts và 1 file khác', 'editing main.ts and 1 more file'));
  assert.equal(codexToolHint("const p=load('page');await p.screenshot(Buffer.from('vi'));text(await tools.view_image({path}))"), 'view_image', 'a lone word says nothing');
  assert.equal(codexToolHint("await eval(load('view'))('images/parts/sleeve.png','first')"), 'images/parts/sleeve.png');
  assert.equal(codexToolHint('{"cell_id":"g3:43"}'), null);
});

test('while Codex only waits for a command, the command is shown', async t => {
  const poll = (s: number, id: string, input: string) => record(s, 'response_item', { type: 'custom_tool_call', name: 'exec', input, call_id: id });
  const running = [started(1), call(2, 'c1', 'exec_command', { cmd: 'npm run build' }), result(3, 'c1')];
  const byTool = await readAll(t, ...running, call(4, 'c2', 'wait', { cell_id: 'g1' }));
  const byScript = await readAll(t, ...running, poll(4, 'c2', "text(await tools.write_stdin({session_id:7,chars:'',yield_time_ms:1000}))"));
  for (const tail of [byTool, byScript]) assert.deepEqual([[...tail.state.pendingTools.values()][0]?.hint, tail.state.toolCalls], ['npm run build', 1]);
});

test('thread kinds', () => {
  const kind = (extra: object) => {
    const m = parseMeta(meta(ROOT, extra));
    return [m?.root, m?.parentId, m?.role];
  };
  assert.deepEqual(kind({}), [true, null, null]);
  assert.deepEqual(kind({ source: 'exec' }), [true, null, null]);
  assert.deepEqual(kind({ source: { internal: 'memory_consolidation' } }), [false, null, null]);
  assert.deepEqual(kind({ parent_thread_id: REVIEWER, source: { subagent: { other: 'guardian' } } }), [false, REVIEWER, 'guardian']);
  assert.equal(parseMeta('{"type":"event_msg","payload":{}}'), null);
});

test('a Codex without lock files is reported, but only to someone who uses it', async t => {
  const { world, monitor } = harness(t);
  world.open = null;
  const localStart = new Date(2026, 11, 26, 17, 0).getTime();
  world.now = localStart + 3_600_000;
  await monitor.refreshNow();
  assert.match(inLanguage(monitor.snapshot().sources[0]?.warning ?? '', 'en'), /too old/);
  world.now = localStart + 10 * 86_400_000;
  await monitor.refreshNow();
  assert.equal(monitor.snapshot().sources[0]?.ok, true);
});

test('only a lock that a process holds means the thread is open', { skip: process.platform !== 'win32' }, async t => {
  const home = tempDir(t);
  assert.equal(readOpenThreads(home), null);
  const dir = path.join(home, 'thread-writer-locks');
  fs.mkdirSync(dir);
  for (const name of [ROOT, REVIEWER]) fs.writeFileSync(path.join(dir, `${name}.lock`), '');
  fs.writeFileSync(path.join(dir, '.coordination.lock'), '');
  assert.deepEqual([...(readOpenThreads(home)?.keys() ?? [])], [], 'left behind by a crash');

  const script = "$f=[IO.File]::Open($env:LOCK_FILE,'Open','ReadWrite','ReadWrite,Delete'); $f.Lock(0,[long]::MaxValue); 'held'; [void][Console]::In.ReadLine()";
  const holder = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { env: { ...process.env, LOCK_FILE: path.join(dir, `${ROOT}.lock`) }, windowsHide: true });
  await once(holder.stdout, 'data');
  assert.deepEqual([...(readOpenThreads(home)?.keys() ?? [])], [ROOT]);
  holder.stdin.end('\n');
  await once(holder, 'exit');
  assert.deepEqual([...(readOpenThreads(home)?.keys() ?? [])], []);
});
