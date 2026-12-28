// Entry point: starts the monitor and serves the dashboard, to this machine only or to the whole LAN.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Access, DEVICE_TTL_MS } from './access.ts';
import type { AgentSource } from './agent.ts';
import { Alerts } from './alerts.ts';
import manifest from '../package.json' with { type: 'json' };
import { packaged, readAsset } from './assets.ts';
import { fetchQuota, listSessions } from './claude/cli.ts';
import { claudeHome, findTranscript, projectsDir, sessionsDir } from './claude/paths.ts';
import { isProcessAlive, readSessionFiles } from './claude/sessionFiles.ts';
import { ClaudeSource } from './claude/source.ts';
import { CodexSource } from './codex/source.ts';
import { dataDir, loadConfig, Settings } from './config.ts';
import { appLink, tellApp, whenAppIsGone } from './desktop.ts';
import { GeminiSource } from './gemini/source.ts';
import { AGENT_NAMES } from './labels.ts';
import { inLanguage, isLanguage } from './language.ts';
import { Monitor, type MonitorSnapshot } from './monitor.ts';
import { isLoopback, isOwnHost, lanAddresses } from './network.ts';
import { showToast, toastSupported } from './notify.ts';
import { isDirectory } from './paths.ts';
import { PcMeter } from './pc.ts';
import { system32 } from './programs.ts';
import type { AgentId, Snapshot } from './types.ts';

const settings = new Settings(dataDir);
/** Wording for the console and notifications. */
const say = (vi: string, en: string): string => (settings.language === 'vi' ? vi : en);
const config = loadConfig(settings.language);
const access = new Access({ savedKey: settings.deviceKey, saveKey: key => settings.setDeviceKey(key), now: Date.now });
/** Where this machine itself opens the dashboard. */
const origin = `http://127.0.0.1:${config.port}`;
/** What a click on a notification opens: the board, with that session's details unfolded if one is named. */
const boardLink = (sessionKey?: string): string => (config.desktop ? appLink(sessionKey) : sessionKey ? `${origin}/#s=${encodeURIComponent(sessionKey)}` : origin);
const lanUrls = (): string[] => (config.lan ? lanAddresses().map(address => `http://${address}:${config.port}`) : []);

fs.mkdirSync(config.probeCwd, { recursive: true });

/** The AI tools that can be watched. A new one needs a source of its own and a line here. */
const SOURCES: Record<AgentId, () => AgentSource> = {
  claude: () =>
    new ClaudeSource(
      {
        installed: () => isDirectory(claudeHome()),
        listSessions: () => listSessions(config.claudeCommand),
        readSessionFiles: () => readSessionFiles(sessionsDir()),
        isProcessAlive,
        findTranscript: (cwd, sessionId) => findTranscript(projectsDir(), cwd, sessionId),
        fetchQuota: () => fetchQuota(config.claudeCommand, config.probeCwd),
      },
      { probeCwd: config.probeCwd, sessionsDir: sessionsDir() },
    ),
  codex: () => new CodexSource(),
  gemini: () => new GeminiSource({ quietMs: config.geminiQuietMinutes * 60_000 }),
};

const monitor = new Monitor(
  config.agents.map(id => SOURCES[id]()),
  {
    listIntervalMs: config.listIntervalMs,
    tailIntervalMs: config.tailIntervalMs,
    quotaIntervalMs: config.quotaIntervalSec * 1000,
    now: Date.now,
  },
);

const alerts = new Alerts(
  {
    session: key => monitor.session(key),
    enabled: () => settings.notify && toastSupported,
    language: () => settings.language,
    send: (title, body, sessionKey) => {
      console.log(`[${new Date().toLocaleTimeString('vi-VN')}] ${title}`);
      void showToast(title, body, boardLink(sessionKey)).then(result => {
        if (!result.ok) console.error(`[${say('thông báo', 'notification')}] ${inLanguage(result.error, settings.language)}`);
      });
    },
  },
  { minBusyMs: config.notify.minBusySeconds * 1000, settleMs: config.notify.settleMs },
);
monitor.on('transition', transition => alerts.handle(transition));

/** `local`: the reader is on this machine, the only place the code is shown. */
function compose(snap: MonitorSnapshot, local: boolean): Snapshot {
  return {
    ...snap,
    settings: { notify: settings.notify, notifySupported: toastSupported },
    host: { name: os.hostname(), lanUrls: lanUrls(), code: local && config.lan ? access.code : null },
    version: manifest.version,
  };
}

// ---- live updates (server-sent events) ----

interface Reader {
  /** On this machine. */
  local: boolean;
  /** Also shows how busy the machine is. */
  pc: boolean;
}

/** Open event streams. */
const streams = new Map<http.ServerResponse, Reader>();

const stateFrame = (snap: MonitorSnapshot, local: boolean): string => `event: state\ndata: ${JSON.stringify(compose(snap, local))}\n\n`;

function broadcast(snap: MonitorSnapshot = monitor.snapshot()): void {
  for (const local of [true, false]) {
    const readers = [...streams].filter(([, reader]) => reader.local === local);
    if (readers.length === 0) continue;
    const frame = stateFrame(snap, local);
    for (const [res] of readers) res.write(frame);
  }
}
monitor.on('change', broadcast);

const PC_INTERVAL_MS = 2_000;
const pcMeter = new PcMeter();
let pcTimer: NodeJS.Timeout | null = null;

function broadcastPc(): void {
  const frame = `event: pc\ndata: ${JSON.stringify(pcMeter.read())}\n\n`;
  for (const [res, reader] of streams) if (reader.pc) res.write(frame);
}

/** Measures the machine only while a page shows the figures. */
function setPcTimer(): void {
  const wanted = [...streams.values()].some(reader => reader.pc);
  if (wanted && !pcTimer) {
    pcMeter.restart();
    pcTimer = setInterval(broadcastPc, PC_INTERVAL_MS);
  } else if (!wanted && pcTimer) {
    clearInterval(pcTimer);
    pcTimer = null;
  }
}

function join(res: http.ServerResponse, reader: Reader): void {
  streams.set(res, reader);
  setPcTimer();
}

function leave(res: http.ServerResponse): void {
  streams.delete(res);
  setPcTimer();
}

const heartbeat = setInterval(() => {
  for (const res of streams.keys()) res.write(': ping\n\n');
}, 20_000);

// ---- http ----

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
};

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; frame-ancestors 'none'",
};

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { ...SECURITY_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

async function readBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 4096) throw new Error('body too large');
  }
  const parsed: unknown = raw ? JSON.parse(raw) : {};
  return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : {};
}

/** The pages that show sessions, by address. */
const PAGES: Record<string, string> = { '/': 'index.html', '/decor': 'decor.html', '/widget': 'widget.html' };

/** The files hold no session data, so anyone may load them; without a pass each of the pages is the code form. */
async function serveStatic(urlPath: string, allowed: boolean, res: http.ServerResponse): Promise<void> {
  try {
    let relative = PAGES[urlPath] ?? decodeURIComponent(urlPath.slice(1));
    if (Object.values(PAGES).includes(relative) && !allowed) relative = 'login.html';
    let content: string | Buffer = await readAsset(config.publicDir, relative);
    // A browser where no language was picked yet starts with this machine's.
    if (relative.endsWith('.html')) content = content.toString('utf8').replace('<html lang="vi">', `<html lang="${settings.language}">`);
    res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': CONTENT_TYPES[path.extname(relative)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(content);
  } catch {
    sendJson(res, 404, { error: 'not found' });
  }
}

// Browsers share cookies between the ports of one host, so the name carries the port.
const PASS_COOKIE = `idem_${config.port}`;

function passOf(req: http.IncomingMessage): string | null {
  const prefix = `${PASS_COOKIE}=`;
  const pair = (req.headers.cookie ?? '').split(';').map(part => part.trim()).find(part => part.startsWith(prefix));
  return pair ? pair.slice(prefix.length) : null;
}

function enterCode(typed: unknown, req: http.IncomingMessage, res: http.ServerResponse): void {
  // Tries made during a lock are not logged, or one device could flood the console.
  const wasLocked = access.locked;
  const attempt = access.enter(typeof typed === 'string' ? typed : '');
  const from = `[${new Date().toLocaleTimeString('vi-VN')}] ${req.socket.remoteAddress}`;
  if (attempt.ok) {
    console.log(`${from} ${say('đã nhập đúng mã và vào xem bảng', 'entered the right code and opened the dashboard')}`);
    // No `Secure`: the board is served over plain http.
    res.setHeader('Set-Cookie', `${PASS_COOKIE}=${attempt.pass}; Path=/; Max-Age=${DEVICE_TTL_MS / 1000}; HttpOnly; SameSite=Lax`);
    sendJson(res, 200, { ok: true });
    return;
  }
  if (!wasLocked) {
    const minutes = Math.ceil(attempt.retryAfterMs / 60_000);
    const lock = minutes > 0 ? say(`, tạm khoá nhập mã ${minutes} phút`, `, entering codes is locked for ${minutes} min`) : '';
    console.log(`${from} ${say('nhập sai mã', 'entered a wrong code')}${lock}`);
  }
  sendJson(res, attempt.retryAfterMs > 0 ? 429 : 401, { ok: false, retryAfterMs: attempt.retryAfterMs });
}

/** New code, and every other device is out at once, including those with the board open. */
function changeCode(): void {
  access.rotate();
  for (const [res, { local }] of streams) {
    if (local) continue;
    // Removed right away, not on 'close': the broadcast below must not write to an ended response.
    leave(res);
    res.end();
  }
  console.log(`${say('Mã xác nhận mới', 'New access code')}: ${spaced(access.code)}`);
  broadcast();
}

const spaced = (code: string): string => `${code.slice(0, 3)} ${code.slice(3)}`;

async function handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  // The page shows prompts and replies from local sessions. Refusing any other Host or Origin
  // keeps a web page in the same browser from reading it or from triggering the actions below.
  if (!isOwnHost(req.headers.host, req.socket.localAddress, config.port)) {
    sendJson(res, 403, { error: 'forbidden host' });
    return;
  }
  const url = URL.parse(req.url ?? '/', origin);
  if (!url) {
    sendJson(res, 400, { error: 'bad request' });
    return;
  }
  // This machine opened by its own network address counts as another device: only loopback is
  // certain to be local, since a container or virtual machine here can appear under that address.
  const local = isLoopback(req.socket.remoteAddress);
  const allowed = local || access.accepts(passOf(req));
  if (!allowed && url.pathname.startsWith('/api/') && url.pathname !== '/api/login') {
    sendJson(res, 401, { error: 'code required' });
    return;
  }

  if (req.method === 'GET') {
    if (url.pathname === '/api/state') {
      sendJson(res, 200, compose(monitor.snapshot(), local));
    } else if (url.pathname === '/api/events') {
      res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive' });
      res.write(`retry: 2000\n\n${stateFrame(monitor.snapshot(), local)}`);
      join(res, { local, pc: url.searchParams.has('pc') });
      req.on('close', () => leave(res));
    } else {
      await serveStatic(url.pathname, allowed, res);
    }
    return;
  }

  if (req.method === 'POST') {
    const fromOrigin = req.headers.origin;
    if ((fromOrigin !== undefined && fromOrigin !== `http://${req.headers.host}`) || !(req.headers['content-type'] ?? '').includes('application/json')) {
      sendJson(res, 403, { error: 'forbidden' });
      return;
    }
    let body: Record<string, unknown>;
    try {
      body = await readBody(req);
    } catch {
      sendJson(res, 400, { error: 'bad request' });
      return;
    }
    if (url.pathname === '/api/login') {
      enterCode(body.code, req, res);
    } else if (url.pathname === '/api/code/change' && local) {
      changeCode();
      sendJson(res, 200, { ok: true });
    } else if (url.pathname === '/api/quota/refresh') {
      void monitor.refreshQuota();
      sendJson(res, 202, { ok: true });
    } else if (url.pathname === '/api/settings') {
      if (typeof body.notify === 'boolean') settings.setNotify(body.notify);
      // Another device picks a language for its own page only, not for this machine's notifications.
      if (local && isLanguage(body.language)) settings.setLanguage(body.language);
      broadcast();
      sendJson(res, 200, { notify: settings.notify, language: settings.language });
    } else if (url.pathname === '/api/notify/test') {
      const title = say('Thông báo thử', 'Test notification');
      const text = say('IDE Manager sẽ báo ở đây khi một session xong lượt hoặc cần bạn.', 'IDE Manager will tell you here when a session finishes or needs you.');
      sendJson(res, 200, await showToast(title, text, boardLink()));
    } else {
      sendJson(res, 404, { error: 'not found' });
    }
    return;
  }

  sendJson(res, 405, { error: 'method not allowed' });
}

const server = http.createServer((req, res) => {
  handle(req, res).catch(err => {
    console.error(err);
    if (!res.headersSent) sendJson(res, 500, { error: 'internal error' });
    else res.end();
  });
});

/** Whether what already holds the port is another copy of this program. */
async function alreadyRunning(): Promise<boolean> {
  try {
    const response = await fetch(`${origin}/api/state`, { signal: AbortSignal.timeout(3000) });
    const state: unknown = await response.json();
    // `quota` is what versions that only knew Claude had in place of `quotas`.
    return typeof state === 'object' && state !== null && 'sessions' in state && ('quotas' in state || 'quota' in state);
  } catch {
    return false;
  }
}

/** Whether that copy also has the widget's page; versions up to 0.3.1 do not. */
const servesWidget = (): Promise<boolean> =>
  fetch(`${origin}/widget`, { signal: AbortSignal.timeout(3000) }).then(
    response => response.ok,
    () => false,
  );

function fail(message: string): void {
  console.error(message);
  if (config.desktop) {
    tellApp({ error: message }, () => process.exit(1));
    return;
  }
  if (!packaged || !process.stdin.isTTY) process.exit(1);
  // Started by double-click: the window closes with the process, taking the message with it.
  console.error(say('\nNhấn Enter để đóng.', '\nPress Enter to close.'));
  process.stdin.once('data', () => process.exit(1));
}

server.on('error', (err: NodeJS.ErrnoException) => {
  if (err.code !== 'EADDRINUSE') {
    fail(String(err.stack ?? err));
    return;
  }
  void alreadyRunning().then(async running => {
    if (running && config.desktop) {
      // The app shows what the other copy serves, and starts one again when that is gone.
      if (await servesWidget()) tellApp({ origin }, () => process.exit(0));
      else fail(say('Một bản IDE Manager cũ đang chạy. Hãy đóng nó rồi mở lại ứng dụng.', 'An older IDE Manager is running. Close it, then open the app again.'));
    } else if (running && config.open) {
      openBrowser(origin);
      // Give the detached launcher a moment before the process goes away.
      setTimeout(() => process.exit(0), 500);
    } else if (running) {
      fail(`${say('IDE Manager đã chạy sẵn', 'IDE Manager is already running')}: ${origin}`);
    } else {
      const file = path.join(config.desktop && packaged ? dataDir : config.rootDir, 'monitor.config.json');
      if (config.desktop) fail(say(`Cổng ${config.port} đang bị chương trình khác dùng. Đặt "port" khác trong ${file}`, `Port ${config.port} is in use by another program. Set another "port" in ${file}`));
      else fail(
        say(
          `Cổng ${config.port} đang bị chương trình khác dùng. Đổi cổng bằng --port 4681, hoặc đặt "port" trong ${file}`,
          `Port ${config.port} is in use by another program. Use another one with --port 4681, or set "port" in ${file}`,
        ),
      );
    }
  });
});

function openBrowser(url: string): void {
  const launch: [string, string[]] = process.platform === 'win32' ? [system32('cmd.exe'), ['/c', 'start', '', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  spawn(launch[0], launch[1], { windowsHide: true, stdio: 'ignore', detached: true })
    .on('error', () => {})
    .unref();
}

server.listen(config.port, config.lan ? '0.0.0.0' : '127.0.0.1', () => {
  monitor.start();
  if (config.desktop) {
    tellApp({ origin });
    return;
  }
  const running = say(`IDE Manager đang chạy  (${packaged ? 'đóng cửa sổ này' : 'Ctrl+C'} để dừng)`, `IDE Manager is running  (${packaged ? 'close this window' : 'Ctrl+C'} to stop)`);
  console.log(`${running}\n`);
  console.log(`${say('  Máy này:            ', '  This machine:   ')}${origin}`);
  if (config.lan) {
    const urls = lanUrls();
    console.log(`${say('  Máy khác cùng mạng: ', '  Other devices:  ')}${urls.length > 0 ? urls.join('  ') : say('chưa có, máy này chưa nối mạng', 'none, this machine is not on a network')}`);
    console.log(`${say('  Mã xác nhận:        ', '  Access code:    ')}${spaced(access.code)}`);
    console.log(say('\nMáy khác phải nhập mã này mới xem được bảng. Chỉ mở cho máy này: thêm --local', '\nOther devices must enter this code to see the dashboard. To allow this machine only, add --local'));
  }
  const watched = monitor.snapshot().agents.map(id => AGENT_NAMES[id]);
  const none = say('chưa thấy Claude Code, Codex hay Gemini CLI trên máy này', 'no Claude Code, Codex or Gemini CLI found on this machine');
  console.log(`\n${say('Đang theo dõi', 'Watching')}: ${watched.length > 0 ? watched.join(', ') : none}\n`);
  if (config.open) openBrowser(origin);
});

function shutdown(): void {
  clearInterval(heartbeat);
  monitor.stop();
  alerts.stop();
  for (const res of streams.keys()) res.end();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
// At once, so that an installer that has just closed the app can replace this program too.
if (config.desktop) whenAppIsGone(() => process.exit(0));
