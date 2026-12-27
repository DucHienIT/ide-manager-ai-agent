// Where Gemini CLI keeps its conversations (~/.gemini, or $GEMINI_CLI_HOME/.gemini), shared by the
// terminal and the VS Code extension's agent mode:
//   tmp/<project>/.project_root                          the folder the project stands for
//   tmp/<project>/chats/session-<time>-<id>.jsonl        one conversation, append-only
//   tmp/<project>/chats/<session id>/<id>.jsonl          the subagents of a conversation
// Not documented; checked against Gemini CLI 0.50.

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { trueCase } from '../paths.ts';

export function geminiHome(): string {
  return path.join(process.env.GEMINI_CLI_HOME?.trim() || os.homedir(), '.gemini');
}

export interface ChatFile {
  file: string;
  /** Path below tmp/, without the extension: stays the same for the life of the conversation. */
  id: string;
  projectDir: string;
  /** Reliable here, unlike with Codex: Gemini opens and closes the file for every line it adds. */
  modifiedAt: number;
}

async function chatsIn(dir: string, root: string, projectDir: string, name: RegExp): Promise<ChatFile[]> {
  const names = await fsp.readdir(dir).catch(() => []);
  const found = await Promise.all(
    names.filter(n => name.test(n)).map(async (n): Promise<ChatFile | null> => {
      const file = path.join(dir, n);
      const stat = await fsp.stat(file).catch(() => null);
      return stat?.isFile() ? { file, id: path.relative(root, file).replaceAll('\\', '/').replace(/\/chats\//, '/').replace(/\.jsonl$/, ''), projectDir, modifiedAt: stat.mtimeMs } : null;
    }),
  );
  return found.filter(chat => chat !== null);
}

/** Every conversation of every project. Older versions wrote one .json per chat; those are left out. */
export async function listChats(home: string): Promise<ChatFile[]> {
  const root = path.join(home, 'tmp');
  const projects = await fsp.readdir(root).catch(() => []);
  const lists = await Promise.all(projects.map(p => chatsIn(path.join(root, p, 'chats'), root, path.join(root, p), /^session-.+\.jsonl$/)));
  return lists.flat();
}

/** The files of the subagents that a session started. */
export function listSubagentChats(chat: ChatFile, sessionId: string): Promise<ChatFile[]> {
  // The same clean-up Gemini applies before it uses the id as a folder name.
  const folder = sessionId.replace(/[^a-zA-Z0-9_-]/g, '_');
  return chatsIn(path.join(path.dirname(chat.file), folder), path.join(chat.projectDir, '..'), chat.projectDir, /\.jsonl$/);
}

/** The project's folder. Gemini writes it in lower case, so ask the disk how it is really spelled. */
export function projectRoot(projectDir: string): string {
  try {
    return trueCase(fs.readFileSync(path.join(projectDir, '.project_root'), 'utf8').trim());
  } catch {
    return '';
  }
}
