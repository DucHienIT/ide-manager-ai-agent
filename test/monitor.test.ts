import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import type { CliSession } from '../src/claude/cli.ts';
import type { SessionFileInfo } from '../src/claude/sessionFiles.ts';
import { ClaudeSource, normalizeStatus, type ClaudeDeps } from '../src/claude/source.ts';
import { inLanguage, localized } from '../src/language.ts';
import { Monitor, type Transition } from '../src/monitor.ts';
import type { QuotaView } from '../src/types.ts';

const PROBE_CWD = path.join(os.tmpdir(), 'idem-probe');

function cli(over: Partial<CliSession>): CliSession {
  return { pid: 100, cwd: 'D:\\Work\\app', kind: 'interactive', startedAt: 1_000, sessionId: 'aaaaaaaa-0000-0000-0000-000000000001', id: null, name: 'Fix the build', status: 'busy', state: null, waitingFor: null, ...over };
}

function fileInfo(session: CliSession, over: Partial<SessionFileInfo> = {}): SessionFileInfo {
  return { ...session, statusUpdatedAt: null, promptedAt: null, entrypoint: 'cli', version: '2.1.358', ...over };
}

/** A monitor wired to an in-memory world the test can change between refreshes. */
function harness() {
  const world = {
    listed: [] as CliSession[],
    files: new Map<number, SessionFileInfo>(),
    alive: new Set<number>(),
    cliFails: false,
    transcripts: new Map<string, string>(),
    now: 10_000,
  };
  const deps: ClaudeDeps = {
    installed: () => true,
    listSessions: async () => {
      if (world.cliFails) throw new Error('claude: command not found');
      return world.listed;
    },
    readSessionFiles: () => world.files,
    isProcessAlive: pid => world.alive.has(pid),
    findTranscript: (_cwd, sessionId) => world.transcripts.get(sessionId) ?? null,
    fetchQuota: async (): Promise<QuotaView> => ({ agent: 'claude', fetchedAt: world.now, ok: true, error: null, limits: [], rawLines: [] }),
  };
  const monitor = new Monitor([new ClaudeSource(deps, { probeCwd: PROBE_CWD, sessionsDir: null })], { listIntervalMs: 5_000, tailIntervalMs: 1_000, quotaIntervalMs: 0, now: () => world.now });
  const transitions: Transition[] = [];
  monitor.on('transition', t => transitions.push(t));
  return { world, monitor, transitions };
}

test('a session seen for the first time is not a status change', async () => {
  const { world, monitor, transitions } = harness();
  world.listed = [cli({ status: 'busy' })];
  await monitor.refreshNow();
  assert.equal(monitor.snapshot().sessions.length, 1);
  assert.deepEqual(transitions, []);
});

test('busy to idle reports how long the turn ran', async () => {
  const { world, monitor, transitions } = harness();
  const session = cli({ status: 'busy' });
  world.listed = [session];
  world.files.set(100, fileInfo(session, { statusUpdatedAt: 4_000 }));
  await monitor.refreshNow();
  assert.equal(monitor.snapshot().sessions[0]?.statusSince, 4_000, 'the session file says when it went busy');

  world.now = 64_000;
  const idle = cli({ status: 'idle' });
  world.listed = [idle];
  world.files.set(100, fileInfo(idle, { statusUpdatedAt: 63_500 }));
  await monitor.refreshNow();
  assert.deepEqual(transitions, [{ key: session.sessionId, from: 'busy', to: 'idle', at: 64_000, busyForMs: 60_000 }]);
  assert.equal(monitor.snapshot().sessions[0]?.statusSince, 63_500);
});

test('waiting carries what the session is waiting for', async () => {
  const { world, monitor, transitions } = harness();
  world.listed = [cli({ status: 'busy' })];
  await monitor.refreshNow();
  world.listed = [cli({ status: 'waiting', waitingFor: 'permission prompt' })];
  await monitor.refreshNow();
  const view = monitor.snapshot().sessions[0];
  assert.equal(view?.status, 'waiting');
  assert.deepEqual(view?.waitingLabel, localized('chờ bạn duyệt quyền', 'needs your permission'));
  assert.equal(transitions.at(-1)?.to, 'waiting');
});

test('a session that is closed leaves the board at once, and the others stay', async () => {
  const { world, monitor, transitions } = harness();
  const other = cli({ pid: 200, sessionId: 'bbbbbbbb-0000-0000-0000-000000000002', status: 'idle' });
  world.listed = [cli({}), other];
  await monitor.refreshNow();
  world.listed = [other];
  await monitor.refreshNow();
  assert.deepEqual(monitor.snapshot().sessions.map(s => s.sessionId), [other.sessionId]);
  assert.deepEqual(transitions, []);
});

test('a session that comes back is live again and read on', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'idem-monitor-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const session = cli({ status: 'idle' });
  const file = path.join(dir, 'transcript.jsonl');
  const say = (text: string) => `${JSON.stringify({ type: 'last-prompt', lastPrompt: text })}\n`;
  fs.writeFileSync(file, say('first'));
  const { world, monitor } = harness();
  world.transcripts.set(session.sessionId ?? '', file);
  world.listed = [session];
  await monitor.refreshNow();
  world.listed = [];
  await monitor.refreshNow();

  fs.appendFileSync(file, say('second'));
  world.listed = [cli({ status: 'busy', pid: 200 })];
  await monitor.refreshNow();
  const view = monitor.snapshot().sessions[0];
  assert.deepEqual([view?.status, view?.lastPrompt], ['busy', 'second']);
});

test('the same process starting a new conversation replaces its row', async () => {
  const { world, monitor, transitions } = harness();
  world.listed = [cli({ sessionId: 'aaaaaaaa-0000-0000-0000-000000000001' })];
  await monitor.refreshNow();
  world.listed = [cli({ sessionId: 'bbbbbbbb-0000-0000-0000-000000000002' })];
  await monitor.refreshNow();
  const sessions = monitor.snapshot().sessions;
  assert.deepEqual(sessions.map(s => s.sessionId), ['bbbbbbbb-0000-0000-0000-000000000002']);
  assert.deepEqual(transitions, [], 'a new conversation is not a status change of the old one');
});

test('our own quota probe and finished background sessions are not shown', async () => {
  const { world, monitor } = harness();
  world.listed = [
    cli({ pid: 1, sessionId: 'cccccccc-0000-0000-0000-000000000003', cwd: PROBE_CWD }),
    cli({ pid: null, sessionId: null, id: 'bg1', kind: 'background', status: null, state: 'done' }),
    cli({ pid: 2, sessionId: null, id: 'bg2', kind: 'background', status: null, state: 'working' }),
  ];
  await monitor.refreshNow();
  const sessions = monitor.snapshot().sessions;
  assert.deepEqual(sessions.map(s => [s.key, s.status]), [['bg:bg2', 'busy']]);

  // Seen alive, then finished: Claude Code still lists it, the board does not.
  world.listed = [cli({ pid: null, sessionId: null, id: 'bg2', kind: 'background', status: null, state: 'failed' })];
  await monitor.refreshNow();
  assert.deepEqual(monitor.snapshot().sessions, []);
});

test('when the CLI cannot run, live session files are used and the page is told', async () => {
  const { world, monitor } = harness();
  const live = cli({ pid: 7, status: 'idle' });
  const stale = cli({ pid: 8, sessionId: 'dddddddd-0000-0000-0000-000000000004' });
  world.files.set(7, fileInfo(live));
  world.files.set(8, fileInfo(stale));
  world.alive.add(7);
  world.cliFails = true;
  await monitor.refreshNow();
  const snap = monitor.snapshot();
  assert.deepEqual(snap.sessions.map(s => s.pid), [7], 'a file left by a dead process is ignored');
  assert.equal(snap.sources[0]?.ok, false);
  const warning = snap.sources[0]?.warning ?? '';
  assert.match(inLanguage(warning, 'vi'), /^Không chạy được .*command not found/);
  assert.match(inLanguage(warning, 'en'), /^Could not run .*command not found/);
});

test('token figures come from the transcript', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'idem-monitor-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const sessionId = 'eeeeeeee-0000-0000-0000-000000000005';
  const file = path.join(dir, `${sessionId}.jsonl`);
  const usage = { input_tokens: 10, output_tokens: 500, cache_read_input_tokens: 899_000, cache_creation_input_tokens: 990, cache_creation: { ephemeral_5m_input_tokens: 990, ephemeral_1h_input_tokens: 0 } };
  const line = (block: object) => JSON.stringify({ type: 'assistant', timestamp: '2026-12-26T07:00:00.000Z', message: { id: 'msg_1', model: 'claude-fable-5-2', content: [block], stop_reason: 'end_turn', usage } });
  fs.writeFileSync(file, `${line({ type: 'thinking', thinking: '' })}\n${line({ type: 'text', text: 'All tests pass.' })}\n${JSON.stringify({ type: 'last-prompt', lastPrompt: 'run the tests' })}\n`);

  const { world, monitor } = harness();
  world.listed = [cli({ sessionId, status: 'idle', name: null })];
  world.transcripts.set(sessionId, file);
  await monitor.refreshNow();
  const view = monitor.snapshot().sessions[0];
  assert.equal(view?.usage.apiCalls, 1);
  assert.equal(view?.usage.tokens.output, 500);
  assert.equal(view?.contextTokens, 900_000);
  assert.equal(view?.contextWindow, 1_000_000);
  assert.equal(view?.lastPrompt, 'run the tests');
  assert.equal(view?.lastReply, 'All tests pass.');
  assert.equal(view?.name, 'app', 'an unnamed session is shown by its folder');
  assert.equal(view?.transcriptPath, file);
});

const MINUTE = 60_000;
const OPENED = Date.parse('2026-12-29T07:00:00.000Z');

/** A session whose turn began when it was opened, with a transcript and a folder for its subagents. */
function backgroundHarness(t: { after(fn: () => void): void }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'idem-background-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const { world, monitor, transitions } = harness();
  const sessionId = 'ffffffff-0000-0000-0000-000000000006';
  const transcript = path.join(dir, `${sessionId}.jsonl`);
  fs.mkdirSync(path.join(dir, sessionId, 'subagents'), { recursive: true });
  fs.writeFileSync(transcript, '');
  world.transcripts.set(sessionId, transcript);
  world.now = OPENED;
  const timestamp = () => new Date(world.now).toISOString();
  const write = (record: object) => fs.appendFileSync(transcript, `${JSON.stringify({ timestamp: timestamp(), ...record })}\n`);
  const result = (toolUseResult: object) => write({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: '' }] }, toolUseResult });
  return {
    monitor,
    transitions,
    result,
    launch: (agentId: string) => result({ isAsync: true, status: 'async_launched', agentId }),
    notify: (id: string, rest: string) => write({ type: 'queue-operation', operation: 'enqueue', content: `<task-notification>\n<task-id>${id}</task-id>\n${rest}\n</task-notification>` }),
    /** The subagent's own files. */
    subagent(id: string, meta: object) {
      const file = path.join(dir, sessionId, 'subagents', `agent-${id}`);
      fs.appendFileSync(`${file}.jsonl`, `${JSON.stringify({ type: 'user', isSidechain: true, timestamp: timestamp(), message: { content: 'look into it' } })}\n`);
      fs.writeFileSync(`${file}.meta.json`, JSON.stringify({ requestShape: 'background', ...meta }));
    },
    /** Lets time pass and Claude Code report this status. */
    async report(status: 'busy' | 'idle' | 'waiting', minutes: number, startedAt = OPENED) {
      world.now = OPENED + minutes * MINUTE;
      const session = cli({ sessionId, status, startedAt });
      const before = world.files.get(100);
      world.listed = [session];
      world.files.set(100, fileInfo(session, { statusUpdatedAt: before?.status === status ? before.statusUpdatedAt : world.now }));
      await monitor.refreshNow();
      const view = monitor.snapshot().sessions[0];
      assert.ok(view);
      return view;
    },
  };
}

test('a session is running until its background subagents are done', async t => {
  const { launch, notify, subagent, report, transitions } = backgroundHarness(t);
  await report('busy', 0);
  launch('a1');
  launch('a2');
  subagent('a1', {});
  subagent('a2', {});
  await report('busy', 1);

  const resting = await report('idle', 2);
  assert.equal(resting.status, 'busy', 'the turn is over, the subagents are not');
  assert.equal(resting.statusSince, OPENED, 'still the same stretch of work');
  assert.deepEqual(resting.note, localized('Đang đợi việc chạy nền', 'Waiting for background work'));
  const silent = await report('idle', 10);
  assert.deepEqual([silent.status, silent.subagents.map(a => a.state)], ['busy', ['running', 'running']], 'a subagent can be silent for minutes');

  subagent('a1', { finished: true });
  notify('a1', '<status>completed</status>');
  const one = await report('idle', 11);
  assert.deepEqual([one.status, one.subagents.map(a => a.state)], ['busy', ['running', 'finished']]);

  subagent('a2', { finished: true });
  notify('a2', '<status>completed</status>');
  assert.equal((await report('idle', 11)).status, 'busy', 'about to take up the result');
  const reporting = await report('busy', 11.05);
  assert.deepEqual([reporting.status, reporting.note], ['busy', null]);
  assert.deepEqual(transitions, []);

  const done = await report('idle', 12);
  assert.deepEqual([done.status, done.statusSince], ['idle', OPENED + 12 * MINUTE]);
  assert.deepEqual(transitions.map(({ from, to, busyForMs }) => [from, to, busyForMs]), [['busy', 'idle', 12 * MINUTE]], 'announced once, for all of the work');
});

test('a background subagent that is stopped, or set to work again', async t => {
  const { launch, notify, result, report } = backgroundHarness(t);
  await report('busy', 0);
  launch('a1');
  assert.equal((await report('idle', 1)).status, 'busy');
  notify('a1', '<status>killed</status>');
  assert.equal((await report('idle', 1)).status, 'busy', 'the session may be about to go on');
  assert.equal((await report('idle', 3)).status, 'idle', 'it did not');

  notify('a1', '<summary>Agent "Check" is working again: another agent (a2) sent it a message after it had stopped</summary>');
  const again = await report('idle', 5);
  assert.deepEqual([again.status, again.statusSince], ['busy', OPENED + 3 * MINUTE], 'not since the turn before');
  notify('a1', '<status>completed</status>\n<result>all good</result>');
  await report('busy', 6);
  assert.equal((await report('idle', 7)).status, 'idle');

  await report('busy', 40);
  result({ success: true, message: 'Resuming agent a1', resumedAgentId: 'a1' });
  assert.equal((await report('idle', 41)).status, 'busy');
});

test('a workflow in the background counts too, a command or a monitor does not', async t => {
  const { result, notify, report } = backgroundHarness(t);
  await report('busy', 0);
  result({ stdout: '', backgroundTaskId: 'b1' });
  result({ taskId: 'm1', timeoutMs: 1_800_000, persistent: false });
  notify('m1', '<event>one more line</event>');
  assert.equal((await report('idle', 1)).status, 'idle', 'a dev server would run forever');

  await report('busy', 2);
  result({ status: 'async_launched', taskId: 'w1', taskType: 'local_workflow', runId: 'wf_1' });
  assert.equal((await report('idle', 3)).status, 'busy');
  await report('busy', 4);
  result({ message: 'Successfully stopped task: w1', task_id: 'w1', task_type: 'local_workflow' });
  assert.equal((await report('idle', 5)).status, 'idle', 'stopping a workflow sends no notification');
});

test('background work without a recorded end does not keep a session running forever', async t => {
  const { launch, subagent, report } = backgroundHarness(t);
  await report('busy', 0);
  launch('a1');
  subagent('a1', {});
  assert.equal((await report('idle', 19)).status, 'busy');
  assert.equal((await report('idle', 21)).status, 'idle', 'silent for too long');

  subagent('a1', {});
  assert.equal((await report('idle', 22)).status, 'busy', 'it is there after all');
  assert.equal((await report('idle', 23, OPENED + 22.5 * MINUTE)).status, 'idle', 'the session was closed and opened again, which ended it');
});

test('a session that waits for the person says so, whatever runs in the background', async t => {
  const { launch, report } = backgroundHarness(t);
  await report('busy', 0);
  launch('a1');
  assert.equal((await report('waiting', 1)).status, 'waiting');
});

test('status normalisation', () => {
  assert.equal(normalizeStatus({ status: 'busy', state: null }), 'busy');
  assert.equal(normalizeStatus({ status: 'waiting', state: 'working' }), 'waiting', 'the live status wins over the background state');
  assert.equal(normalizeStatus({ status: null, state: 'blocked' }), 'waiting');
  assert.equal(normalizeStatus({ status: null, state: 'stopped' }), 'ended');
  assert.equal(normalizeStatus({ status: 'something-new', state: null }), 'unknown');
});
