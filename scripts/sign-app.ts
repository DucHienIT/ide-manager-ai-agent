// Signs the installer for the app's updater and writes dist/latest.json, where installed copies of
// the app read which version is the latest. The private key stays outside the repo; its public half
// is in desktop/tauri.conf.json.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import config from '../desktop/tauri.conf.json' with { type: 'json' };

const root = path.resolve(import.meta.dirname, '..');
const key = process.env.TAURI_SIGNING_PRIVATE_KEY_PATH ?? path.join(os.homedir(), '.tauri', 'ide-manager.key');
const downloads = 'https://github.com/DucHienIT/ide-manager-ai-agent/releases/download';

/** Signs one version of the app: gives back the signature of a file. */
export type Signer = (file: string) => string;

/** Null without the key or its password, which only a release needs. */
export async function signerFor(version: string): Promise<Signer | null> {
  if (!fs.existsSync(key)) return null;
  const password = process.env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD ?? (await ask(`Mật khẩu của ${key} (Enter để bỏ qua nếu chỉ build thử): `));
  if (password === '') return null;
  const sign: Signer = file => {
    const tauri = path.join(root, 'node_modules', '@tauri-apps', 'cli', 'tauri.js');
    // The password goes by way of the environment: other programs can read a command line.
    const env = { ...process.env, TAURI_SIGNING_PRIVATE_KEY_PASSWORD: password };
    execFileSync(process.execPath, [tauri, 'signer', 'sign', '--private-key-path', key, '--app-version', version, file], { env, stdio: ['ignore', 'ignore', 'inherit'] });
    const signature = fs.readFileSync(`${file}.sig`, 'utf8');
    fs.rmSync(`${file}.sig`);
    return signature;
  };
  // A wrong password or key had better show now than after the build.
  const probe = path.join(root, 'build', 'probe');
  fs.mkdirSync(path.dirname(probe), { recursive: true });
  fs.writeFileSync(probe, 'probe');
  if (keyId(sign(probe)) !== keyId(config.plugins.updater.pubkey)) {
    throw new Error(`"pubkey" trong desktop/tauri.conf.json không phải nội dung của ${key}.pub. Bản đã cài sẽ từ chối bản cập nhật này.`);
  }
  return sign;
}

export function writeManifest(file: string, version: string, installer: string, sign: Signer): void {
  const url = `${downloads}/v${version}/${path.basename(installer)}`;
  const manifest = { version, pub_date: new Date().toISOString(), platforms: { 'windows-x86_64': { signature: sign(installer), url } } };
  fs.writeFileSync(file, `${JSON.stringify(manifest, null, 2)}\n`);
}

/** Which key a public key or a signature belongs to. In both, the second line has it after two bytes for the kind. */
function keyId(minisign: string): string {
  const line = Buffer.from(minisign, 'base64').toString().split('\n')[1] ?? '';
  return Buffer.from(line, 'base64').subarray(2, 10).toString('hex');
}

/** Reads a line without showing it. Empty when nobody is there to type. */
async function ask(question: string): Promise<string> {
  if (!process.stdin.isTTY) return '';
  process.stdout.write(question);
  const silent = new Writable({ write: (_chunk, _encoding, done) => done() });
  const lines = createInterface({ input: process.stdin, output: silent, terminal: true });
  const answer = await lines.question('');
  lines.close();
  process.stdout.write('\n');
  return answer;
}
