// Everything this app asks of the `claude` command line. Two read-only calls:
//   claude agents --json --all   the documented way to list sessions and their status
//   claude -p /usage ...         the plan's usage limits; runs locally and spends no model tokens

import { spawn } from 'node:child_process';
import { num, str } from '../json.ts';
import { errorWording, inLanguage, type Localized, localized, LocalizedError, mapWording, type Wording } from '../language.ts';
import { findProgram, system32 } from '../programs.ts';
import type { QuotaLimit, QuotaView } from '../types.ts';

export interface CliSession {
  pid: number | null;
  cwd: string | null;
  kind: string | null;
  startedAt: number | null;
  sessionId: string | null;
  /** Short id of a background session. */
  id: string | null;
  name: string | null;
  status: string | null;
  state: string | null;
  waitingFor: string | null;
}

interface RunResult {
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

const SAFE_ARG = /^[\w./:=-]+$/;

function killTree(pid: number | undefined): void {
  if (pid === undefined) return;
  if (process.platform === 'win32') {
    // The direct child may be the shell that runs the .cmd file; /T takes the CLI it started down with it.
    spawn(system32('taskkill.exe'), ['/pid', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).on('error', () => {});
  } else {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      // already gone
    }
  }
}

/**
 * Runs the CLI without a shell, except where it is a `.cmd` file, as npm installs it on Windows:
 * only cmd.exe can run those. Its command line is then made of fixed strings from this file,
 * checked anyway; the path arrives through the environment, so no character in it can be misread.
 */
export async function runClaude(command: string, args: string[], options: { cwd?: string; timeoutMs: number }): Promise<RunResult> {
  for (const arg of args) if (!SAFE_ARG.test(arg)) throw new Error(`unsafe CLI argument: ${arg}`);
  const file = await findProgram(command);
  if (!file) throw new LocalizedError(localized(`không tìm thấy lệnh ${command}`, `command not found: ${command}`));
  const batch = /\.(?:cmd|bat)$/i.test(file);
  // The second variable keeps the .cmd file itself from starting a program out of the current folder.
  const env = batch ? { ...process.env, IDEM_COMMAND: file, NoDefaultCurrentDirectoryInExePath: '1' } : process.env;
  const [program, programArgs] = batch ? [system32('cmd.exe'), ['/d', '/s', '/c', `""%IDEM_COMMAND%" ${args.join(' ')}"`]] : [file, args];
  return new Promise(resolve => {
    const child = spawn(program, programArgs, { windowsVerbatimArguments: batch, windowsHide: true, cwd: options.cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => (stdout += chunk));
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => (stderr += chunk));
    const timer = setTimeout(() => {
      timedOut = true;
      killTree(child.pid);
    }, options.timeoutMs);
    const finish = (code: number | null) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr, timedOut });
    };
    child.on('error', err => {
      stderr += String(err);
      finish(null);
    });
    child.on('close', finish);
  });
}

function describeFailure(what: string, r: RunResult): Localized {
  if (r.timedOut) return localized(`${what}: quá thời gian chờ`, `${what}: timed out`);
  const detail = r.stderr.trim().split(/\r?\n/)[0] ?? '';
  const rest = `${r.code ?? '?'}${detail ? ` (${detail.slice(0, 200)})` : ''}`;
  return localized(`${what}: mã thoát ${rest}`, `${what}: exit code ${rest}`);
}

export function parseSessionList(stdout: string): CliSession[] {
  const start = stdout.indexOf('[');
  if (start === -1) throw new LocalizedError(localized('không thấy mảng JSON trong kết quả', 'no JSON array in the output'));
  const parsed: unknown = JSON.parse(stdout.slice(start));
  if (!Array.isArray(parsed)) throw new LocalizedError(localized('kết quả không phải mảng', 'the output is not an array'));
  const sessions: CliSession[] = [];
  for (const item of parsed) {
    if (typeof item !== 'object' || item === null) continue;
    const s = item as Record<string, unknown>;
    sessions.push({
      pid: num(s.pid),
      cwd: str(s.cwd),
      kind: str(s.kind),
      startedAt: num(s.startedAt),
      sessionId: str(s.sessionId),
      id: str(s.id),
      name: str(s.name),
      status: str(s.status),
      state: str(s.state),
      waitingFor: str(s.waitingFor),
    });
  }
  return sessions;
}

export async function listSessions(command: string): Promise<CliSession[]> {
  const r = await runClaude(command, ['agents', '--json', '--all'], { timeoutMs: 10_000 });
  if (r.code !== 0) throw new LocalizedError(describeFailure('claude agents --json', r));
  return parseSessionList(r.stdout);
}

function limitLabel(limit: Record<string, unknown>): Wording {
  const kind = str(limit.kind) ?? '';
  const group = str(limit.group) ?? '';
  const scope = typeof limit.scope === 'object' && limit.scope !== null ? (limit.scope as Record<string, unknown>) : null;
  const named = (key: string): string | null => {
    const part = scope?.[key];
    return typeof part === 'object' && part !== null ? str((part as Record<string, unknown>).display_name) : null;
  };
  const scopeName = named('model') ?? named('surface');
  const base = group === 'weekly' ? localized('Tuần này', 'This week') : /session|five|5h|hour/.test(`${group} ${kind}`) ? localized('Phiên 5 giờ', '5-hour session') : group || kind || localized('Hạn mức', 'Limit');
  if (scopeName) return mapWording(base, text => `${text} · ${scopeName}`);
  return kind.endsWith('_all') ? localized(`${inLanguage(base, 'vi')} · mọi model`, `${inLanguage(base, 'en')} · all models`) : base;
}

/** Reads the `usage_report` that the /usage local command attaches to its stream-json output. */
export function parseUsageStream(stdout: string, fetchedAt: number): QuotaView {
  const limits: QuotaLimit[] = [];
  let resultText = '';
  for (const line of stdout.split(/\r?\n/)) {
    if (!line.startsWith('{')) continue;
    let event: Record<string, unknown>;
    try {
      event = JSON.parse(line) as Record<string, unknown>;
    } catch {
      continue;
    }
    if (event.type === 'result' && typeof event.result === 'string') resultText = event.result;
    const report = event.usage_report;
    if (typeof report !== 'object' || report === null) continue;
    const rateLimits = (report as Record<string, unknown>).rate_limits;
    const list = typeof rateLimits === 'object' && rateLimits !== null ? (rateLimits as Record<string, unknown>).limits : null;
    if (!Array.isArray(list)) continue;
    limits.length = 0;
    for (const item of list) {
      if (typeof item !== 'object' || item === null) continue;
      const l = item as Record<string, unknown>;
      const percent = num(l.percent);
      if (percent === null) continue;
      limits.push({ kind: str(l.kind) ?? 'limit', label: limitLabel(l), percent, resetsAt: str(l.resets_at), severity: str(l.severity), active: l.is_active === true });
    }
  }
  const rawLines = limits.length > 0 ? [] : resultText.split(/\r?\n/).filter(l => /%\s*used/i.test(l)).slice(0, 4);
  const ok = limits.length > 0 || rawLines.length > 0;
  return { agent: 'claude', fetchedAt, ok, error: ok ? null : localized('Lệnh /usage không trả về hạn mức nào', 'The /usage command returned no usage limits'), limits, rawLines };
}

/**
 * `--safe-mode` keeps the person's hooks, plugins and MCP servers out of this throwaway run, and
 * `--no-session-persistence` keeps it out of their session history.
 */
export async function fetchQuota(command: string, cwd: string): Promise<QuotaView> {
  const fetchedAt = Date.now();
  try {
    const r = await runClaude(command, ['-p', '/usage', '--safe-mode', '--output-format', 'stream-json', '--verbose', '--no-session-persistence'], { cwd, timeoutMs: 60_000 });
    if (r.code !== 0) return { agent: 'claude', fetchedAt, ok: false, error: describeFailure('claude -p /usage', r), limits: [], rawLines: [] };
    return parseUsageStream(r.stdout, fetchedAt);
  } catch (err) {
    return { agent: 'claude', fetchedAt, ok: false, error: errorWording(err), limits: [], rawLines: [] };
  }
}
