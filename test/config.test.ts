import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { Settings } from '../src/config.ts';

test('saved settings: one value does not wipe the other, and damaged ones are not used', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'idem-settings-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const key = 'ab'.repeat(32);

  const first = new Settings(dir);
  assert.deepEqual([first.notify, first.language, first.deviceKey], [true, 'vi', null]);
  first.setDeviceKey(key);
  first.setNotify(false);
  first.setLanguage('en');
  const second = new Settings(dir);
  assert.deepEqual([second.notify, second.language, second.deviceKey], [false, 'en', key]);

  fs.writeFileSync(path.join(dir, 'settings.json'), '{"notify": true, "language": "xx", "deviceKey": ""}');
  const damaged = new Settings(dir);
  assert.deepEqual([damaged.language, damaged.deviceKey], ['vi', null]);
});
