// Builds the desktop app's installer, dist/IDE-Manager-Setup.exe: first the server as a program of
// its own, then the app in desktop/ with that server beside it. With the signing key at hand it also
// writes dist/latest.json, which a release needs for installed copies to update themselves.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import manifest from '../package.json' with { type: 'json' };
import { signerFor, writeManifest } from './sign-app.ts';

const { version } = manifest;
const sign = await signerFor(version);
// Only after the question for the password, since this takes a while.
const { exe } = await import('./build-exe.ts');

const root = path.resolve(import.meta.dirname, '..');
const desktop = path.join(root, 'desktop');
const installer = path.join(root, 'dist', 'IDE-Manager-Setup.exe');
const latest = path.join(root, 'dist', 'latest.json');

// Tauri wants the name to end in the platform, and installs the file without that ending: see
// `command` in desktop/src/server.rs.
fs.mkdirSync(path.join(desktop, 'binaries'), { recursive: true });
fs.copyFileSync(exe, path.join(desktop, 'binaries', 'ide-manager-server-x86_64-pc-windows-msvc.exe'));

// Said here and not in tauri.conf.json, where it would keep the app from compiling without that file.
const config = { bundle: { externalBin: ['binaries/ide-manager-server'] } };
const tauri = path.join(root, 'node_modules', '@tauri-apps', 'cli', 'tauri.js');
execFileSync(process.execPath, [tauri, 'build', '--ci', '--config', JSON.stringify(config)], { cwd: desktop, stdio: 'inherit' });

fs.mkdirSync(path.dirname(installer), { recursive: true });
fs.copyFileSync(path.join(desktop, 'target', 'release', 'bundle', 'nsis', `IDE Manager_${version}_x64-setup.exe`), installer);
console.log(`Xong: ${installer} (${Math.round(fs.statSync(installer).size / 1e6)} MB)`);

// One from an earlier build would point at another installer.
fs.rmSync(latest, { force: true });
if (sign) {
  writeManifest(latest, version, installer, sign);
  console.log(`Xong: ${latest}`);
} else {
  console.log('Không ký, nên không có latest.json: chỉ để dùng thử, đừng phát hành bản này.');
}
