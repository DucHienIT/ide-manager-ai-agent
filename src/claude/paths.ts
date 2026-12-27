import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** Claude Code's data directory. CLAUDE_CONFIG_DIR is the documented way to relocate it. */
export function claudeHome(): string {
  const override = process.env.CLAUDE_CONFIG_DIR?.trim();
  return override ? override : path.join(os.homedir(), '.claude');
}

export function sessionsDir(home: string = claudeHome()): string {
  return path.join(home, 'sessions');
}

export function projectsDir(home: string = claudeHome()): string {
  return path.join(home, 'projects');
}

/** How Claude Code names a project's folder: every non-alphanumeric character becomes a dash. */
export function projectSlug(cwd: string): string {
  return cwd.replace(/[^a-zA-Z0-9]/g, '-');
}

const SAFE_ID = /^[A-Za-z0-9_-]{6,80}$/;

/** A value is only used as a file name when it looks like an id. */
export function isSafeId(value: unknown): value is string {
  return typeof value === 'string' && SAFE_ID.test(value);
}

/**
 * Locates `<sessionId>.jsonl`. The slug rule is internal to Claude Code, so a miss on the derived
 * folder falls back to looking in every project folder.
 */
export function findTranscript(projects: string, cwd: string | null, sessionId: string): string | null {
  if (!isSafeId(sessionId)) return null;
  const file = `${sessionId}.jsonl`;
  if (cwd) {
    const direct = path.join(projects, projectSlug(cwd), file);
    if (fs.existsSync(direct)) return direct;
  }
  let dirs: string[];
  try {
    dirs = fs.readdirSync(projects);
  } catch {
    return null;
  }
  for (const dir of dirs) {
    const candidate = path.join(projects, dir, file);
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}
