import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { readConfigFile, Settings } from '../src/config.ts';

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

test('the packaged app does not take the command to run from the folder it was downloaded to', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'idem-config-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const [downloads, own] = [path.join(root, 'downloads'), path.join(root, 'own')];
  const write = (dir: string, values: object) => {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'monitor.config.json'), JSON.stringify(values));
  };
  const warn = t.mock.method(console, 'warn', () => {});

  write(downloads, { port: 5000, quotaIntervalSec: 60, claudeCommand: 'planted' });
  assert.deepEqual(readConfigFile('en', downloads, own), { port: 5000, quotaIntervalSec: 60 });
  assert.match(String(warn.mock.calls[0]?.arguments[0]), /Ignoring "claudeCommand"/);
  write(own, { port: 6000, claudeCommand: 'chosen' });
  assert.deepEqual(readConfigFile('en', downloads, own), { port: 6000, quotaIntervalSec: 60, claudeCommand: 'chosen' });
  assert.deepEqual(readConfigFile('en', downloads, null), { port: 5000, quotaIntervalSec: 60, claudeCommand: 'planted' }, 'run from source, the project folder is the person’s own');
});
