// ~/.claude/sessions/<pid>.json: one small file per running session. Undocumented, so it is used
// only for extras the CLI listing leaves out (when the status last changed, how the session was
// started) and as a fallback list when the CLI cannot be run.

import fs from 'node:fs';
import path from 'node:path';
import { num, str } from '../json.ts';
import type { CliSession } from './cli.ts';

export interface SessionFileInfo extends CliSession {
  statusUpdatedAt: number | null;
  promptedAt: number | null;
  entrypoint: string | null;
  version: string | null;
}

export function readSessionFiles(dir: string): Map<number, SessionFileInfo> {
  const byPid = new Map<number, SessionFileInfo>();
  let names: string[];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return byPid;
  }
  for (const name of names) {
    if (!/^\d+\.json$/.test(name)) continue;
    try {
      const raw: unknown = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
      if (typeof raw !== 'object' || raw === null) continue;
      const f = raw as Record<string, unknown>;
      const pid = num(f.pid) ?? Number.parseInt(name, 10);
      byPid.set(pid, {
        pid,
        cwd: str(f.cwd),
        kind: str(f.kind),
        startedAt: num(f.startedAt),
        sessionId: str(f.sessionId),
        id: str(f.id),
        name: str(f.name),
        status: str(f.status),
        state: str(f.state),
        waitingFor: str(f.waitingFor),
        statusUpdatedAt: num(f.statusUpdatedAt),
        promptedAt: num(f.promptedAt),
        entrypoint: str(f.entrypoint),
        version: str(f.version),
      });
    } catch {
      // A file caught mid-write or in a newer format: skip it this round.
    }
  }
  return byPid;
}

export function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    // EPERM: the process exists but belongs to someone else.
    return (err as NodeJS.ErrnoException).code === 'EPERM';
  }
}
