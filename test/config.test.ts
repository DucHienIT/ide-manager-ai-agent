import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { Settings } from '../src/config.ts';

test('saved settings: one value does not wipe the other, and a damaged key is not used', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'idem-settings-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const key = 'ab'.repeat(32);

  const first = new Settings(dir);
  assert.deepEqual([first.notify, first.deviceKey], [true, null]);
  first.setDeviceKey(key);
  first.setNotify(false);
  const second = new Settings(dir);
  assert.deepEqual([second.notify, second.deviceKey], [false, key]);

  fs.writeFileSync(path.join(dir, 'settings.json'), '{"notify": true, "deviceKey": ""}');
  assert.equal(new Settings(dir).deviceKey, null);
});
