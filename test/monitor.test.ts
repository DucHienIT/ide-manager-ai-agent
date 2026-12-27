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

test('status normalisation', () => {
  assert.equal(normalizeStatus({ status: 'busy', state: null }), 'busy');
  assert.equal(normalizeStatus({ status: 'waiting', state: 'working' }), 'waiting', 'the live status wins over the background state');
  assert.equal(normalizeStatus({ status: null, state: 'blocked' }), 'waiting');
  assert.equal(normalizeStatus({ status: null, state: 'stopped' }), 'ended');
  assert.equal(normalizeStatus({ status: 'something-new', state: null }), 'unknown');
});
