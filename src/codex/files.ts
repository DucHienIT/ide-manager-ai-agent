// Where Codex keeps its threads ($CODEX_HOME, by default ~/.codex), shared by the CLI, the IDE
// extension and the desktop app:
//   sessions/<year>/<month>/<day>/rollout-<time>-<thread id>.jsonl   one conversation, append-only
//   thread-writer-locks/<thread id>.lock                             held while a process has it open
//   session_index.jsonl                                              thread names
// None of this is documented; checked against Codex 0.180 and its public source.

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { isObject, type Json, obj, parseObject, str } from '../json.ts';

export function codexHome(): string {
  return process.env.CODEX_HOME?.trim() || path.join(os.homedir(), '.codex');
}

/**
 * Whether some process holds the lock on this file. Codex locks the whole file, and on Windows a
 * locked range cannot be read by anyone else, so one attempt to read a byte tells, without ever
 * taking the lock ourselves. The file alone proves nothing: a crash or a shutdown leaves it behind.
 */
function isHeld(file: string): boolean {
  // Elsewhere the lock is invisible to readers. The file is all there is to go by.
  if (process.platform !== 'win32') return true;
  let fd: number | null = null;
  try {
    fd = fs.openSync(file, 'r');
    fs.readSync(fd, Buffer.alloc(1), 0, 1, 0);
    return false;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EBUSY';
  } finally {
    if (fd !== null) fs.closeSync(fd);
  }
}

const LOCK_NAME = /^([0-9a-f]{8}-[0-9a-f-]{27})\.lock$/;

/**
 * The threads that are open right now, each with the time it was opened. Null when this Codex
 * predates the lock files (mid-2026), and so leaves no trace of what is open.
 */
export function readOpenThreads(home: string): Map<string, number> | null {
  const dir = path.join(home, 'thread-writer-locks');
  let names: string[];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return null;
  }
  const open = new Map<string, number>();
  for (const name of names) {
    const id = LOCK_NAME.exec(name)?.[1];
    if (!id) continue;
    const file = path.join(dir, name);
    if (!isHeld(file)) continue;
    const stat = fs.statSync(file, { throwIfNoEntry: false });
    if (stat) open.set(id, stat.mtimeMs);
  }
  return open;
}

export interface Rollout {
  threadId: string;
  file: string;
  /** Start time as written in the file name. Local time, sorts as text. */
  started: string;
}

// A thread that was reverted continues in a new file, whose name has a second id after an underscore.
const ROLLOUT_NAME = /^rollout-(\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d)-([0-9a-f]{8}-[0-9a-f-]{27})(?:_[0-9a-f-]{36})?\.jsonl$/;

/** Every rollout by thread id; the latest file for a thread that has several. */
export async function listRollouts(home: string): Promise<Map<string, Rollout>> {
  const root = path.join(home, 'sessions');
  const names = await fsp.readdir(root, { recursive: true }).catch(() => []);
  const byThread = new Map<string, Rollout>();
  for (const name of names) {
    const match = ROLLOUT_NAME.exec(path.basename(name));
    if (!match?.[1] || !match[2]) continue;
    const known = byThread.get(match[2]);
    if (!known || known.started < match[1]) byThread.set(match[2], { threadId: match[2], file: path.join(root, name), started: match[1] });
  }
  return byThread;
}

export interface ThreadMeta {
  id: string;
  /** The thread this one works for: set for subagents and for Codex's own automatic reviewer. */
  parentId: string | null;
  /** Started by a person, not by another thread or by Codex itself. */
  root: boolean;
  /** What a subagent is for: `guardian`, `review`, or the name or role it was given. */
  role: string | null;
  cwd: string;
  originator: string | null;
  source: string | null;
  version: string | null;
  startedAt: number | null;
}

function subagentRole(meta: Json, source: unknown): string | null {
  const named = str(meta.agent_nickname) ?? str(meta.agent_role);
  if (named) return named;
  const kind = isObject(source) ? source.subagent : null;
  if (typeof kind === 'string') return kind;
  return isObject(kind) ? (str(kind.other) ?? Object.keys(kind)[0] ?? null) : null;
}

export function parseMeta(line: string): ThreadMeta | null {
  const record = parseObject(line);
  if (record?.type !== 'session_meta') return null;
  const meta = obj(record.payload);
  const id = str(meta.id);
  if (!id) return null;
  const { source } = meta;
  const spawned = obj(obj(obj(source).subagent).thread_spawn);
  const parentId = str(meta.parent_thread_id) ?? str(spawned.parent_thread_id);
  const internal = isObject(source) && ('subagent' in source || 'internal' in source);
  return {
    id,
    parentId,
    root: !parentId && !internal,
    role: subagentRole(meta, source),
    cwd: str(meta.cwd) ?? '',
    originator: str(meta.originator),
    source: str(source),
    version: str(meta.cli_version),
    startedAt: Date.parse(str(meta.timestamp) ?? '') || null,
  };
}

const HEAD_CHUNK = 64 * 1024;
const HEAD_MAX = 4 * 1024 * 1024;

/** A rollout's first line says what the thread is. It carries the full system prompt, so it is long. */
export async function readMeta(file: string): Promise<ThreadMeta | null> {
  const handle = await fsp.open(file, 'r').catch(() => null);
  if (!handle) return null;
  try {
    const chunks: Buffer[] = [];
    for (let position = 0; position < HEAD_MAX; ) {
      const { bytesRead, buffer } = await handle.read(Buffer.alloc(HEAD_CHUNK), 0, HEAD_CHUNK, position);
      if (bytesRead === 0) return null;
      const chunk = buffer.subarray(0, bytesRead);
      const end = chunk.indexOf(0x0a);
      chunks.push(end === -1 ? chunk : chunk.subarray(0, end));
      if (end !== -1) return parseMeta(Buffer.concat(chunks).toString('utf8'));
      position += bytesRead;
    }
    return null;
  } finally {
    await handle.close();
  }
}

/** The end of a file, from its first complete line within the last `bytes`. */
export async function readEnd(file: string, bytes: number): Promise<string[]> {
  const handle = await fsp.open(file, 'r').catch(() => null);
  if (!handle) return [];
  try {
    const { size } = await handle.stat();
    const start = Math.max(0, size - bytes);
    const buffer = Buffer.alloc(size - start);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, start);
    const lines = buffer.subarray(0, bytesRead).toString('utf8').split('\n');
    return start > 0 ? lines.slice(1) : lines;
  } finally {
    await handle.close();
  }
}

/** Thread names. The file is append-only, so the last entry for a thread is its current name. */
export function readThreadNames(home: string): Map<string, string> {
  const names = new Map<string, string>();
  let text: string;
  try {
    text = fs.readFileSync(path.join(home, 'session_index.jsonl'), 'utf8');
  } catch {
    return names;
  }
  for (const line of text.split('\n')) {
    const entry = line.length > 2 ? parseObject(line) : null;
    const id = str(entry?.id);
    const name = str(entry?.thread_name)?.trim();
    if (id && name) names.set(id, name);
  }
  return names;
}
