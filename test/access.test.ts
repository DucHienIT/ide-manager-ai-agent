import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Access, DEVICE_TTL_MS } from '../src/access.ts';

function setup(savedKey: string | null = null) {
  const world = { now: 1_000_000, saved: savedKey };
  const open = () => new Access({ savedKey: world.saved, saveKey: key => (world.saved = key), now: () => world.now });
  return { world, open, access: open() };
}
const wrong = (access: Access) => (access.code === '000000' ? '000001' : '000000');

function passFor(access: Access): string {
  const attempt = access.enter(access.code);
  assert.ok(attempt.ok);
  return attempt.pass;
}

test('the right code gives a pass, also when typed with the space it is shown with', () => {
  const { access } = setup();
  assert.match(access.code, /^\d{6}$/);
  assert.equal(access.accepts(passFor(access)), true);
  assert.equal(access.enter(` ${access.code.slice(0, 3)} ${access.code.slice(3)}`).ok, true);
});

test('no pass, a made-up pass or a pass with a later expiry is refused', () => {
  const { access } = setup();
  const [expires, signature] = passFor(access).split('.');
  for (const pass of [null, '', '.', 'x', `${expires}.`, `${expires}.x`, `.${signature}`, `${Number(expires) + 1}.${signature}`]) assert.equal(access.accepts(pass), false, String(pass));
});

test('a pass runs out', () => {
  const { access, world } = setup();
  const pass = passFor(access);
  world.now += DEVICE_TTL_MS - 1;
  assert.equal(access.accepts(pass), true);
  world.now += 1;
  assert.equal(access.accepts(pass), false);
});

test('a restart keeps devices signed in', () => {
  const { access, open } = setup();
  assert.equal(open().accepts(passFor(access)), true);
});

test('changing the code voids every pass and the old code, also after a restart', () => {
  const { access, open } = setup();
  const pass = passFor(access);
  const before = access.code;
  access.rotate();
  assert.equal(access.accepts(pass), false);
  assert.equal(open().accepts(pass), false);
  // One time in a million the new code is the old one.
  if (access.code !== before) assert.equal(access.enter(before).ok, false);
  assert.equal(access.accepts(passFor(access)), true);
});

test('repeated wrong codes lock entry for longer each time, even for the right code', () => {
  const { access, world } = setup();
  for (let i = 0; i < 4; i++) assert.deepEqual(access.enter(wrong(access)), { ok: false, retryAfterMs: 0 });
  assert.deepEqual(access.enter(wrong(access)), { ok: false, retryAfterMs: 60_000 });
  world.now += 59_000;
  assert.deepEqual(access.enter(access.code), { ok: false, retryAfterMs: 1_000 });
  world.now += 1_000;
  assert.deepEqual(access.enter(wrong(access)), { ok: false, retryAfterMs: 120_000 });
  for (let i = 0; i < 10; i++) {
    world.now += 3_600_000;
    access.enter(wrong(access));
  }
  assert.deepEqual(access.enter(access.code), { ok: false, retryAfterMs: 3_600_000 });
  world.now += 3_600_000;
  assert.equal(access.enter(access.code).ok, true);
  assert.deepEqual(access.enter(wrong(access)), { ok: false, retryAfterMs: 0 }, 'the right code clears the count');
});

test('changing the code lifts a lock', () => {
  const { access } = setup();
  for (let i = 0; i < 5; i++) access.enter(wrong(access));
  assert.equal(access.enter(access.code).ok, false);
  access.rotate();
  assert.equal(access.enter(access.code).ok, true);
});
