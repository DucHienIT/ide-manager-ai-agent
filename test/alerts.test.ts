import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { Alerts } from '../src/alerts.ts';
import { type Language, localized } from '../src/language.ts';
import type { Transition } from '../src/monitor.ts';
import { emptyUsage, type SessionStatus, type SessionView } from '../src/types.ts';

function view(status: SessionStatus, over: Partial<SessionView> = {}): SessionView {
  return {
    key: 'k1', agent: 'claude', sessionId: 'k1', pid: 1, name: 'Fix the build', cwd: 'D:\\Work\\app', project: 'app', kind: 'interactive', entrypoint: 'cli', version: null,
    status, state: null, waitingFor: null, waitingLabel: null, note: null, startedAt: 0, statusSince: 0, promptedAt: null, model: null, contextTokens: 0, contextWindow: null,
    usage: emptyUsage(), subagentUsage: emptyUsage(), subagents: [], prompts: 1, toolCalls: 0, activeTools: [], lastPrompt: 'fix it', lastReply: '## Done\n\nAll 12 tests pass.', lastReplyAt: null, lastActivityAt: null, transcriptPath: null,
    ...over,
  };
}

function setup(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const sent: string[][] = [];
  const world = { current: view('busy') as SessionView | null, enabled: true, language: 'vi' as Language };
  const alerts = new Alerts({ session: () => world.current, enabled: () => world.enabled, language: () => world.language, send: (title, body, key) => sent.push([title, body, key]) }, { minBusyMs: 20_000, settleMs: 2_500 });
  const change = (from: SessionStatus, to: SessionStatus, busyForMs: number | null = null): Transition => ({ key: 'k1', from, to, at: 0, busyForMs });
  return { alerts, sent, world, change, advance: (ms: number) => t.mock.timers.tick(ms) };
}

test('a long turn that ends is announced once it has stayed idle', t => {
  const { alerts, sent, world, change, advance } = setup(t);
  world.current = view('idle');
  alerts.handle(change('busy', 'idle', 125_000));
  advance(2_499);
  assert.equal(sent.length, 0, 'not before the settle delay');
  advance(1);
  assert.deepEqual(sent, [['Xong lượt: Fix the build', 'Claude · app · chạy 2 phút\nDone', 'k1']]);
});

test('a session that picks up more work right away is not announced', t => {
  const { alerts, sent, world, change, advance } = setup(t);
  world.current = view('idle');
  alerts.handle(change('busy', 'idle', 125_000));
  advance(1_000);
  world.current = view('busy');
  alerts.handle(change('idle', 'busy'));
  advance(10_000);
  assert.deepEqual(sent, []);
});

test('short turns end quietly', t => {
  const { alerts, sent, world, change, advance } = setup(t);
  world.current = view('idle');
  alerts.handle(change('busy', 'idle', 5_000));
  advance(10_000);
  assert.deepEqual(sent, []);
});

test('a turn of unknown length is announced rather than swallowed', t => {
  const { alerts, sent, world, change, advance } = setup(t);
  world.current = view('idle', { lastReply: null });
  alerts.handle(change('busy', 'idle', null));
  advance(2_500);
  assert.deepEqual(sent, [['Xong lượt: Fix the build', 'Claude · app', 'k1']]);
});

test('a session that needs the person is announced immediately', t => {
  const { alerts, sent, world, change } = setup(t);
  world.current = view('waiting', { waitingFor: 'permission prompt', waitingLabel: localized('chờ bạn duyệt quyền', 'needs your permission') });
  alerts.handle(change('busy', 'waiting', 3_000));
  assert.deepEqual(sent, [['Cần bạn: Fix the build', 'Claude · app · chờ bạn duyệt quyền', 'k1']]);

  world.current = view('waiting', { agent: 'codex', waitingLabel: localized('chờ bạn trả lời', 'needs your answer'), note: 'Giữ hay bỏ bàn tay?' });
  alerts.handle(change('busy', 'waiting', 3_000));
  assert.equal(sent[1]?.[1], 'Codex · app · chờ bạn trả lời\nGiữ hay bỏ bàn tay?', 'with the question, when it is known');
});

test('notifications follow the language that is set, in our words but not in the agent’s', t => {
  const { alerts, sent, world, change, advance } = setup(t);
  world.language = 'en';
  world.current = view('waiting', { waitingLabel: localized('chờ bạn trả lời', 'needs your answer'), note: 'Giữ hay bỏ?' });
  alerts.handle(change('busy', 'waiting', 3_000));
  world.current = view('idle', { lastReply: localized('Lỗi: 400', 'Error: 400') });
  alerts.handle(change('busy', 'idle', 3_900_000));
  advance(2_500);
  assert.deepEqual(sent, [
    ['Needs you: Fix the build', 'Claude · app · needs your answer\nGiữ hay bỏ?', 'k1'],
    ['Done: Fix the build', 'Claude · app · ran for 1 h 5 min\nError: 400', 'k1'],
  ]);
});

test('a session closed before its end was announced is not announced', t => {
  const { alerts, sent, world, change, advance } = setup(t);
  alerts.handle(change('busy', 'idle', 125_000));
  world.current = null;
  advance(10_000);
  assert.deepEqual(sent, []);
});

test('nothing is sent while notifications are off, or for other changes', t => {
  const { alerts, sent, world, change, advance } = setup(t);
  world.enabled = false;
  world.current = view('idle');
  alerts.handle(change('busy', 'idle', 125_000));
  advance(5_000);
  world.enabled = true;
  alerts.handle(change('waiting', 'idle'));
  advance(5_000);
  assert.deepEqual(sent, []);
});

test('control characters in names and replies do not reach the console or the notification', t => {
  const { alerts, sent, world, change } = setup(t);
  world.current = view('waiting', { name: 'a\u001b]0;b\u0007\u0000\nc\u009b', waitingLabel: localized('x', 'x'), note: 'one\u0000two' });
  alerts.handle(change('busy', 'waiting', 3_000));
  assert.deepEqual(sent, [['Cần bạn: a ]0;b   c ', 'Claude · app · x\none two', 'k1']]);
});
