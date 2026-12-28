import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { parseSessionList, parseUsageStream, runClaude } from '../src/claude/cli.ts';
import { localized } from '../src/language.ts';

test('session list: fields are read defensively', () => {
  const stdout = `some banner line\n${JSON.stringify([
    { pid: 28052, cwd: 'd:\\Work\\app', kind: 'interactive', startedAt: 1798256090230, sessionId: '422fd0ad', name: 'Kế hoạch', status: 'idle' },
    { id: 'ab12', kind: 'background', cwd: 'd:\\Work\\app', startedAt: 1, state: 'blocked', status: 'waiting', waitingFor: 'permission prompt', pid: 5 },
    'not an object',
    { pid: '12', status: 7 },
  ])}`;
  const list = parseSessionList(stdout);
  assert.equal(list.length, 3);
  assert.deepEqual(list[0], { pid: 28052, cwd: 'd:\\Work\\app', kind: 'interactive', startedAt: 1798256090230, sessionId: '422fd0ad', id: null, name: 'Kế hoạch', status: 'idle', state: null, waitingFor: null });
  assert.deepEqual([list[1]?.id, list[1]?.state, list[1]?.waitingFor], ['ab12', 'blocked', 'permission prompt']);
  assert.deepEqual([list[2]?.pid, list[2]?.status], [null, null], 'wrong types become null');
  assert.throws(() => parseSessionList('no json here'));
});

// The shape `claude -p /usage --output-format stream-json` printed on 2.1.358.
const usageEvents = [
  { type: 'system', subtype: 'init' },
  {
    type: 'assistant',
    usage_report: {
      rate_limits: {
        limits: [
          { kind: 'weekly_all', group: 'weekly', percent: 44, resets_at: '2026-12-26T10:00:00+00:00', scope: null, severity: 'normal', is_active: true },
          { kind: 'weekly_scoped', group: 'weekly', percent: 18, resets_at: '2026-12-26T10:00:00+00:00', scope: { model: { display_name: 'Fable' }, surface: null }, severity: 'normal', is_active: false },
          { kind: 'session', group: 'session', percent: 7, resets_at: null, scope: null, severity: 'normal', is_active: true },
        ],
      },
    },
  },
  { type: 'result', result: 'Current week (all models): 44% used · resets Dec 26, 5pm\nCurrent week (Fable): 18% used' },
];

test('usage: the structured report is preferred', () => {
  const quota = parseUsageStream(usageEvents.map(e => JSON.stringify(e)).join('\n'), 123);
  assert.equal(quota.ok, true);
  assert.equal(quota.fetchedAt, 123);
  assert.deepEqual(
    quota.limits.map(l => [l.label, l.percent, l.resetsAt, l.active]),
    [
      [localized('Tuần này · mọi model', 'This week · all models'), 44, '2026-12-26T10:00:00+00:00', true],
      [localized('Tuần này · Fable', 'This week · Fable'), 18, '2026-12-26T10:00:00+00:00', false],
      [localized('Phiên 5 giờ', '5-hour session'), 7, null, true],
    ],
  );
  assert.deepEqual(quota.rawLines, []);
});

test('usage: without the report, the "% used" lines are passed through as they are', () => {
  const quota = parseUsageStream(JSON.stringify(usageEvents[2]), 1);
  assert.equal(quota.ok, true);
  assert.equal(quota.limits.length, 0);
  assert.deepEqual(quota.rawLines, ['Current week (all models): 44% used · resets Dec 26, 5pm', 'Current week (Fable): 18% used']);
});

test('usage: an empty answer is reported as a failure', () => {
  const quota = parseUsageStream('', 1);
  assert.equal(quota.ok, false);
  assert.ok(quota.error);
});

test('arguments that a shell could misread are refused', async () => {
  await assert.rejects(runClaude('claude', ['-p', 'hello; rm -rf x'], { timeoutMs: 1000 }), /unsafe/);
});

test('a command that does not exist is reported, not handed to a shell', async () => {
  await assert.rejects(runClaude('echo.x&rem', ['agents'], { timeoutMs: 1000 }), /not found/);
});

test('a .cmd file runs from a folder whose name a shell would misread', { skip: process.platform !== 'win32' }, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'idem & (%OS%) ^ '));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'claude.cmd');
  fs.writeFileSync(file, '@echo off\r\necho got %*\r\nexit /b 3\r\n');
  const r = await runClaude(file, ['agents', '--json'], { timeoutMs: 10_000 });
  assert.deepEqual([r.stdout.trim(), r.code, r.stderr], ['got agents --json', 3, '']);
});
