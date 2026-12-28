// Builds the desktop app's installer, dist/IDE-Manager-Setup.exe: first the server as a program of
// its own, then the app in desktop/ with that server beside it.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { exe } from './build-exe.ts';

const root = path.resolve(import.meta.dirname, '..');
const desktop = path.join(root, 'desktop');
const installer = path.join(root, 'dist', 'IDE-Manager-Setup.exe');

// Tauri wants the name to end in the platform, and installs the file without that ending: see
// `command` in desktop/src/server.rs.
fs.mkdirSync(path.join(desktop, 'binaries'), { recursive: true });
fs.copyFileSync(exe, path.join(desktop, 'binaries', 'ide-manager-server-x86_64-pc-windows-msvc.exe'));

// Said here and not in tauri.conf.json, where it would keep the app from compiling without that file.
const config = { bundle: { externalBin: ['binaries/ide-manager-server'] } };
const tauri = path.join(root, 'node_modules', '@tauri-apps', 'cli', 'tauri.js');
execFileSync(process.execPath, [tauri, 'build', '--ci', '--config', JSON.stringify(config)], { cwd: desktop, stdio: 'inherit' });

const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as { version: string };
fs.mkdirSync(path.dirname(installer), { recursive: true });
fs.copyFileSync(path.join(desktop, 'target', 'release', 'bundle', 'nsis', `IDE Manager_${version}_x64-setup.exe`), installer);
console.log(`Xong: ${installer} (${Math.round(fs.statSync(installer).size / 1e6)} MB)`);
