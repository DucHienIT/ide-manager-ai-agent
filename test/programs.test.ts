import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { findProgram, system32 } from '../src/programs.ts';

const extension = process.platform === 'win32' ? '.cmd' : '';

function folder(t: TestContext, ...programs: string[]): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'idem-programs-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const name of programs) fs.writeFileSync(path.join(dir, name), '', { mode: 0o755 });
  return dir;
}

test('a program in the current folder never stands in for the one in PATH', async t => {
  const name = `claude${extension}`;
  const [planted, real] = [folder(t, name), folder(t, name)];
  const before = process.cwd();
  process.chdir(planted);
  // Runs before the folders are removed: Windows does not delete the current one.
  try {
    assert.equal(await findProgram('claude', ['', '.', real].join(path.delimiter)), path.join(real, name));
    assert.equal(await findProgram('claude', '.'), null);
    assert.equal(await findProgram(`./${name}`, real), null, 'nor does a relative path');
  } finally {
    process.chdir(before);
  }
});

test('commands are found by name, with or without extension, and by full path', async t => {
  const dir = folder(t, `claude${extension}`);
  fs.mkdirSync(path.join(dir, `folder${extension}`));
  const full = path.join(dir, `claude${extension}`);
  for (const command of ['claude', `claude${extension}`, full, path.join(dir, 'claude')]) assert.equal(await findProgram(command, dir), full, command);
  for (const command of ['folder', 'missing', path.join(dir, 'missing')]) assert.equal(await findProgram(command, dir), null, command);
});

test('the Windows programs this app starts are where it looks for them', { skip: process.platform !== 'win32' }, () => {
  for (const program of ['cmd.exe', 'taskkill.exe', 'WindowsPowerShell\\v1.0\\powershell.exe']) assert.ok(fs.existsSync(system32(program)), program);
});
