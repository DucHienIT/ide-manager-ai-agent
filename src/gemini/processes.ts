// Which Gemini CLI processes are running. Gemini leaves nothing behind when it is closed, so this
// is what tells a session at work from one that was closed in the middle of a turn.

import { execFile } from 'node:child_process';
import { num, obj, str } from '../json.ts';
import { system32 } from '../programs.ts';

export interface GeminiProcess {
  pid: number;
  startedAt: number;
}

const TIMEOUT_MS = 15_000;
const RUNTIME = /^(?:node|bun|deno|gemini.*?)(?:\.exe)?$/i;
/** The package's folder, or a program or script called gemini. */
const GEMINI = /gemini-cli|(?:^|[\\/\s"])gemini(?:\.(?:js|mjs|cjs|exe))?(?:["\s]|$)/i;

/** @param command null when the system does not let us see it. */
export function isGemini(name: string, command: string | null): boolean {
  // One we may not look into, such as a terminal run as administrator, could be Gemini.
  return RUNTIME.test(name) && (command === null || GEMINI.test(command));
}

// Session 0 is where Windows services run; nobody types there.
const SCRIPT = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$found = Get-CimInstance Win32_Process -Filter "SessionId <> 0 AND (Name = 'node.exe' OR Name = 'bun.exe' OR Name = 'deno.exe' OR Name LIKE 'gemini%')" -Property ProcessId, Name, CommandLine, CreationDate
ConvertTo-Json -Compress @($found | Where-Object CreationDate | ForEach-Object { @{ pid = $_.ProcessId; name = $_.Name; command = $_.CommandLine; startedAt = ([DateTimeOffset]$_.CreationDate).ToUnixTimeMilliseconds() } })
`;

export function parseWindows(stdout: string): GeminiProcess[] {
  const list: unknown = JSON.parse(stdout);
  if (!Array.isArray(list)) throw new Error('not a list of processes');
  return list.map(obj).flatMap(p => {
    const [pid, startedAt] = [num(p.pid), num(p.startedAt)];
    return pid !== null && startedAt !== null && isGemini(str(p.name) ?? '', str(p.command)) ? [{ pid, startedAt }] : [];
  });
}

/** Lines of `ps -o pid=,lstart=,args=`: `  123 Mon Dec 28 16:01:14 2026 node /usr/local/bin/gemini`. */
export function parsePs(stdout: string): GeminiProcess[] {
  return stdout.split('\n').flatMap(line => {
    const [, pid, started, args] = /^\s*(\d+)\s+(\w+\s+\w+\s+\d+\s+[\d:]+\s+\d+)\s+(.+)$/.exec(line) ?? [];
    if (!pid || !started || !args) return [];
    const name = (args.split(/\s/)[0] ?? '').replace(/^.*\//, '');
    const startedAt = Date.parse(started);
    return isGemini(name, args) && !Number.isNaN(startedAt) ? [{ pid: Number(pid), startedAt }] : [];
  });
}

const SCAN_RETRY_MS = 60_000;
/** Process start times are only good to the second in `ps`. */
const START_SLACK_MS = 2_000;

/** Tells whether a session can still be open, looking through the system's processes only when it has to. */
export class ProcessBook {
  private readonly list: () => Promise<GeminiProcess[] | null>;
  private readonly isAlive: (pid: number) => boolean;
  private known: GeminiProcess[] = [];
  private scannedAt: number | null = null;
  private failed = false;

  constructor(list: () => Promise<GeminiProcess[] | null>, isAlive: (pid: number) => boolean) {
    this.list = list;
    this.isAlive = isAlive;
  }

  /**
   * Whether a process is running that could have written to a session at that time. One that started
   * later belongs to another session. When the processes cannot be listed, the answer is yes.
   */
  async mayBeOpen(writtenAt: number, now: number): Promise<boolean> {
    const found = () => this.known.some(p => p.startedAt <= writtenAt + START_SLACK_MS && this.isAlive(p.pid));
    if (found()) return true;
    const scanIsFresh = this.scannedAt !== null && now - this.scannedAt < (this.failed ? SCAN_RETRY_MS : 1);
    if (!scanIsFresh) {
      const listed = await this.list();
      this.scannedAt = now;
      this.failed = listed === null;
      this.known = listed ?? [];
    }
    return this.failed || found();
  }
}

/** Null when the system would not say. Takes about half a second on Windows, so ask sparingly. */
export function listGeminiProcesses(): Promise<GeminiProcess[] | null> {
  const windows = process.platform === 'win32';
  const [program, args] = windows
    ? [system32('WindowsPowerShell\\v1.0\\powershell.exe'), ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(SCRIPT, 'utf16le').toString('base64')]]
    : ['/bin/ps', ['-axww', '-o', 'pid=,lstart=,args=']];
  return new Promise(resolve => {
    execFile(program, args, { windowsHide: true, timeout: TIMEOUT_MS, maxBuffer: 32 * 1024 * 1024, env: { ...process.env, LC_ALL: 'C' } }, (err, stdout) => {
      try {
        resolve(err ? null : windows ? parseWindows(stdout) : parsePs(stdout));
      } catch {
        resolve(null);
      }
    });
  });
}
