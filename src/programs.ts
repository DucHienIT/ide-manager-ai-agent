// Where the programs this app starts are. Given a bare name, Windows looks in the current folder
// before PATH, and for the packaged exe that is the folder it was saved in, often Downloads: a
// stray `claude.cmd` there would run in place of the real one. So every program is started by its
// full path.

import fsp from 'node:fs/promises';
import path from 'node:path';

/** A program that comes with Windows, by its path below System32. */
export const system32 = (program: string): string => path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', program);

const EXTENSIONS = process.platform === 'win32' ? ['.com', '.exe', '.bat', '.cmd'] : [''];

async function isProgram(file: string): Promise<boolean> {
  try {
    await fsp.access(file, fsp.constants.X_OK);
    return !(await fsp.lstat(file)).isDirectory();
  } catch {
    return false;
  }
}

/** The full path of a command, given as a full path or as a name to look up in PATH; null when there is none. */
export async function findProgram(command: string, searchPath: string = process.env.PATH ?? ''): Promise<string | null> {
  // A relative entry in PATH would bring the current folder back in.
  const folders = searchPath.split(path.delimiter).map(folder => folder.replaceAll('"', '')).filter(folder => path.isAbsolute(folder));
  const bases = path.isAbsolute(command) ? [command] : path.basename(command) === command ? folders.map(folder => path.join(folder, command)) : [];
  const extensions = EXTENSIONS.includes(path.extname(command).toLowerCase()) ? [''] : EXTENSIONS;
  for (const base of bases) {
    for (const extension of extensions) if (await isProgram(base + extension)) return base + extension;
  }
  return null;
}
