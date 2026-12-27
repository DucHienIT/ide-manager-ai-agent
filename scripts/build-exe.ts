// Packs the server, the dashboard files and the Node runtime into dist/IDE-Manager.exe, using
// Node's single-executable support: bundle to one script, turn it into a blob, inject the blob
// into a copy of the node.exe running this build.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';
// @ts-expect-error postject ships no type declarations
import { inject } from 'postject';

const root = path.resolve(import.meta.dirname, '..');
const publicDir = path.join(root, 'public');
const workDir = path.join(root, 'build');
const exe = path.join(root, 'dist', 'IDE-Manager.exe');
const bundle = path.join(workDir, 'server.cjs');
const blob = path.join(workDir, 'sea.blob');
const seaConfig = path.join(workDir, 'sea-config.json');

fs.mkdirSync(workDir, { recursive: true });
fs.mkdirSync(path.dirname(exe), { recursive: true });

await build({
  entryPoints: [path.join(root, 'src', 'server.ts')],
  outfile: bundle,
  bundle: true,
  platform: 'node',
  target: 'node22',
  // The embedded script has to be CommonJS, where import.meta does not exist.
  format: 'cjs',
  define: { 'import.meta.dirname': '__dirname' },
  logLevel: 'warning',
});

// Keyed by the path the page asks for, e.g. "fonts/be-vietnam-pro-latin-400.woff2".
const files = fs.readdirSync(publicDir, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile());
const assets = Object.fromEntries(files.map(entry => path.join(entry.parentPath, entry.name)).map(file => [path.relative(publicDir, file).replaceAll(path.sep, '/'), file]));
fs.writeFileSync(seaConfig, JSON.stringify({ main: bundle, output: blob, disableExperimentalSEAWarning: true, assets }, null, 2));
execFileSync(process.execPath, ['--experimental-sea-config', seaConfig], { stdio: 'inherit' });

try {
  fs.copyFileSync(process.execPath, exe);
} catch (err) {
  const code = (err as NodeJS.ErrnoException).code;
  if (code !== 'EBUSY' && code !== 'EPERM') throw err;
  console.error(`Không ghi được ${exe}. IDE Manager đang chạy? Đóng nó rồi thử lại.`);
  process.exit(1);
}
// The fuse is a fixed marker inside every node binary; see the Node docs, "Single executable applications".
await inject(exe, 'NODE_SEA_BLOB', fs.readFileSync(blob), { sentinelFuse: 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2' });

console.log(`Xong: ${exe} (${Math.round(fs.statSync(exe).size / 1e6)} MB)`);
