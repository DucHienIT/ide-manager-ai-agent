// The dashboard's files: from public/ when run from source, from inside the .exe when packaged.

import fsp from 'node:fs/promises';
import path from 'node:path';
import sea from 'node:sea';

/** Running as the .exe that is installed with the desktop app. */
export const packaged = sea.isSea();

/** Reads one file by its path relative to public/. Rejects when there is no such file. */
export async function readAsset(publicDir: string, relative: string): Promise<Buffer> {
  if (packaged) return Buffer.from(sea.getAsset(relative));
  const file = path.resolve(publicDir, relative);
  if (!file.startsWith(publicDir + path.sep)) throw new Error('outside public/');
  return fsp.readFile(file);
}
