import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { packaged } from './assets.ts';
import { errorWording, inLanguage, isLanguage, type Language, localized, LocalizedError } from './language.ts';
import { AGENT_IDS, type AgentId } from './types.ts';

export interface Config {
  /** Reachable from other devices on the same network, not just from this machine. */
  lan: boolean;
  port: number;
  /** Open the dashboard in the default browser on start. */
  open: boolean;
  /** Started by the desktop app, which has windows of its own. See desktop.ts. */
  desktop: boolean;
  /** Which AI tools to watch. One that was never used on this machine is skipped by itself. */
  agents: AgentId[];
  /** How to invoke Claude Code. A full path works too. */
  claudeCommand: string;
  /** Safety-net poll of the session list; status changes are also picked up at once via a file watcher. */
  listIntervalMs: number;
  tailIntervalMs: number;
  /** Seconds between usage-limit checks. 0 = only when asked from the page. */
  quotaIntervalSec: number;
  /** Gemini does not say which session was closed, so one leaves the board after this much silence at the latest. */
  geminiQuietMinutes: number;
  notify: {
    /** A turn shorter than this ends without a notification. */
    minBusySeconds: number;
    settleMs: number;
  };
  rootDir: string;
  publicDir: string;
  dataDir: string;
  probeCwd: string;
}

// The packaged .exe reads its config from the folder it sits in, but keeps saved settings in the
// user profile, so that running it from the desktop leaves no extra folder there.
const rootDir = packaged ? path.dirname(process.execPath) : path.resolve(import.meta.dirname, '..');
export const dataDir = packaged ? path.join(process.env.LOCALAPPDATA ?? os.homedir(), 'IDE-Manager') : path.join(rootDir, 'data');

const defaults: Config = {
  lan: true,
  port: 4680,
  open: packaged,
  desktop: false,
  agents: [...AGENT_IDS],
  claudeCommand: 'claude',
  listIntervalMs: 5_000,
  tailIntervalMs: 1_000,
  quotaIntervalSec: 180,
  geminiQuietMinutes: 30,
  notify: { minBusySeconds: 20, settleMs: 2_500 },
  rootDir,
  publicDir: path.join(rootDir, 'public'),
  dataDir,
  probeCwd: path.join(os.tmpdir(), 'ide-manager-quota-probe'),
};

function readJson(file: string, language: Language): Record<string, unknown> {
  let text: string;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return {};
  }
  try {
    // Windows editors often save UTF-8 with a byte-order mark, which JSON.parse rejects.
    const parsed: unknown = JSON.parse(text.replace(/^\uFEFF/, ''));
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
    throw new LocalizedError(localized('không phải một object JSON', 'not a JSON object'));
  } catch (err) {
    // A settings file that is silently ignored is worse than one that is loudly wrong.
    console.warn(`${language === 'vi' ? 'Bỏ qua' : 'Ignoring'} ${file}: ${inLanguage(errorWording(err), language)}`);
    return {};
  }
}

const positive = (v: unknown, fallback: number, min = 0): number => (typeof v === 'number' && Number.isFinite(v) && v >= min ? v : fallback);

const CONFIG_FILE = 'monitor.config.json';

/**
 * The packaged app reads its own folder in the user profile too, and takes `claudeCommand` only
 * from there. The folder the exe sits in is often Downloads, where any website can drop a file
 * without asking, and that key decides which program gets run.
 */
export function readConfigFile(language: Language, besideApp: string, ownFolder: string | null): Record<string, unknown> {
  const file = path.join(besideApp, CONFIG_FILE);
  const values = readJson(file, language);
  if (ownFolder === null) return values;
  if ('claudeCommand' in values) {
    delete values.claudeCommand;
    const allowed = path.join(ownFolder, CONFIG_FILE);
    console.warn(language === 'vi' ? `Bỏ qua "claudeCommand" trong ${file}: khoá này chỉ được đọc từ ${allowed}` : `Ignoring "claudeCommand" in ${file}: it is only read from ${allowed}`);
  }
  return { ...values, ...readJson(path.join(ownFolder, CONFIG_FILE), language) };
}

/** Defaults, overridden by monitor.config.json, then by PORT / --port / --open / --no-open / --lan / --local / --desktop. */
export function loadConfig(language: Language, argv: string[] = process.argv.slice(2), env: NodeJS.ProcessEnv = process.env): Config {
  const file = readConfigFile(language, rootDir, packaged ? dataDir : null);
  const fileNotify = typeof file.notify === 'object' && file.notify !== null ? (file.notify as Record<string, unknown>) : {};
  const config: Config = {
    ...defaults,
    lan: typeof file.lan === 'boolean' ? file.lan : defaults.lan,
    port: positive(file.port, defaults.port, 1),
    agents: Array.isArray(file.agents) ? AGENT_IDS.filter(id => (file.agents as unknown[]).includes(id)) : defaults.agents,
    claudeCommand: typeof file.claudeCommand === 'string' && file.claudeCommand.trim() ? file.claudeCommand.trim() : defaults.claudeCommand,
    listIntervalMs: positive(file.listIntervalMs, defaults.listIntervalMs, 500),
    quotaIntervalSec: positive(file.quotaIntervalSec, defaults.quotaIntervalSec),
    geminiQuietMinutes: positive(file.geminiQuietMinutes, defaults.geminiQuietMinutes),
    notify: {
      minBusySeconds: positive(fileNotify.minBusySeconds, defaults.notify.minBusySeconds),
      settleMs: positive(fileNotify.settleMs, defaults.notify.settleMs),
    },
  };
  const envPort = Number(env.PORT);
  if (Number.isInteger(envPort) && envPort > 0) config.port = envPort;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--open') config.open = true;
    else if (arg === '--no-open') config.open = false;
    else if (arg === '--lan') config.lan = true;
    else if (arg === '--local') config.lan = false;
    else if (arg === '--desktop') config.desktop = true;
    else if (arg === '--port') {
      const port = Number(argv[++i]);
      if (Number.isInteger(port) && port > 0) config.port = port;
    }
  }
  if (config.desktop) config.open = false;
  return config;
}

const DEFAULT_LANGUAGE: Language = 'vi';

/** What the program itself saves, kept across restarts in data/settings.json. */
export class Settings {
  private readonly file: string;
  notify: boolean;
  /** Of notifications and the console, and of a page in a browser where none was picked. */
  language: Language;
  /** Signs the passes of devices that have entered the code; null before the first run. See access.ts. */
  deviceKey: string | null;

  constructor(dataDir: string) {
    this.file = path.join(dataDir, 'settings.json');
    const saved = readJson(this.file, DEFAULT_LANGUAGE);
    this.notify = typeof saved.notify === 'boolean' ? saved.notify : true;
    this.language = isLanguage(saved.language) ? saved.language : DEFAULT_LANGUAGE;
    this.deviceKey = typeof saved.deviceKey === 'string' && /^[0-9a-f]{64}$/.test(saved.deviceKey) ? saved.deviceKey : null;
  }

  setNotify(value: boolean): void {
    this.notify = value;
    this.save();
  }

  setLanguage(value: Language): void {
    this.language = value;
    this.save();
  }

  setDeviceKey(value: string): void {
    this.deviceKey = value;
    this.save();
  }

  private save(): void {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(this.file, `${JSON.stringify({ notify: this.notify, language: this.language, deviceKey: this.deviceKey }, null, 2)}\n`);
    } catch {
      // Not being able to save only means the values last until restart.
    }
  }
}
