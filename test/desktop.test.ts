import assert from 'node:assert/strict';
import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { type TestContext, test } from 'node:test';
import manifest from '../package.json' with { type: 'json' };
import { loadConfig } from '../src/config.ts';
import { appLink } from '../src/desktop.ts';

async function freePort(): Promise<number> {
  const probe = net.createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address() as net.AddressInfo;
  probe.close();
  await once(probe, 'close');
  return port;
}

/** The server as the app starts it, on a machine where no agent was ever used. */
function startServer(t: TestContext, port: number): { server: ChildProcess; firstLine: Promise<unknown> } {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'idem-desktop-'));
  const nowhere = path.join(home, 'none');
  const server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', path.resolve(import.meta.dirname, '../src/server.ts'), '--desktop', '--local'], {
    env: { ...process.env, PORT: String(port), CLAUDE_CONFIG_DIR: nowhere, CODEX_HOME: nowhere, GEMINI_CLI_HOME: nowhere },
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  t.after(() => {
    server.kill();
    fs.rmSync(home, { recursive: true, force: true });
  });
  return { server, firstLine: once(createInterface(server.stdout!), 'line').then(([line]) => JSON.parse(line as string)) };
}

test('the app never opens a browser, whatever else is asked for', () => {
  const config = loadConfig('en', ['--desktop', '--open'], {});
  assert.deepEqual([config.desktop, config.open], [true, false]);
});

test('a notification links to a session by its key alone', () => {
  assert.equal(appLink(), 'ide-manager://open');
  // The other end is `session_in` in desktop/src/dashboard.rs.
  assert.equal(appLink('claude:a&b'), 'ide-manager://open?s=claude%3Aa%26b');
});

test('the server says where it is, and ends with the app', async t => {
  const port = await freePort();
  const { server, firstLine } = startServer(t, port);
  assert.deepEqual(await firstLine, { origin: `http://127.0.0.1:${port}` });
  const widget = await fetch(`http://127.0.0.1:${port}/widget`);
  assert.match(await widget.text(), /widget\.js/);
  const state = (await (await fetch(`http://127.0.0.1:${port}/api/state`)).json()) as { version: string };
  assert.equal(state.version, manifest.version);

  // A second one points at the first and leaves.
  const second = startServer(t, port);
  assert.deepEqual(await second.firstLine, { origin: `http://127.0.0.1:${port}` });
  if (second.server.exitCode === null) await once(second.server, 'exit');
  assert.equal(second.server.exitCode, 0);

  server.stdin!.end();
  if (server.exitCode === null) await once(server, 'exit');
  assert.equal(server.exitCode, 0);
});

test('the app is told when another program has the port', async t => {
  const other = http.createServer((_, res) => res.writeHead(404).end()).listen(0, '127.0.0.1');
  await once(other, 'listening');
  t.after(() => other.close());
  const { port } = other.address() as net.AddressInfo;
  const { server, firstLine } = startServer(t, port);
  assert.match(((await firstLine) as { error: string }).error, new RegExp(String(port)));
  if (server.exitCode === null) await once(server, 'exit');
  assert.equal(server.exitCode, 1);
});
