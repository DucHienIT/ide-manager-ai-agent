// Shapes shared by the collector, the HTTP API and (by convention) the browser UI.

import type { Localized, Wording } from './language.ts';

/** The AI tools this app knows how to watch. */
export const AGENT_IDS = ['claude', 'codex', 'gemini'] as const;
export type AgentId = (typeof AGENT_IDS)[number];

/** Normalised session status. `ended` is a finished background session; the board does not show those. */
export type SessionStatus = 'busy' | 'waiting' | 'idle' | 'ended' | 'unknown';

export interface TokenTotals {
  /** Uncached input tokens. */
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite5m: number;
  cacheWrite1h: number;
}

export interface UsageSummary {
  tokens: TokenTotals;
  /** Unique API responses (one response is written to the transcript as several lines). */
  apiCalls: number;
  /** API-equivalent cost of the calls whose model has a price entry. An estimate, not a bill. */
  costUsd: number;
  /** Calls left out of `costUsd` because their model is not in the price table. */
  unpricedCalls: number;
}

export interface ToolActivity {
  name: string;
  hint: Wording | null;
  startedAt: number | null;
}

export interface SubagentView {
  id: string;
  type: string | null;
  description: Wording | null;
  model: string | null;
  state: 'running' | 'finished';
  usage: UsageSummary;
  lastActivityAt: number | null;
}

export interface SessionView {
  /** Stable row identity, unique across agents. */
  key: string;
  agent: AgentId;
  sessionId: string | null;
  pid: number | null;
  name: Wording;
  cwd: string;
  project: string;
  kind: string;
  entrypoint: string | null;
  version: string | null;
  status: SessionStatus;
  /** Background-session state as reported by the CLI (working, blocked, done, failed, stopped). */
  state: string | null;
  waitingFor: string | null;
  /** `waitingFor` in the UI's words; null unless the session is waiting. */
  waitingLabel: Localized | null;
  /** Something about the current status the person should know. */
  note: Wording | null;
  startedAt: number | null;
  /** When the current status began. Null when it was already in this status before we could tell. */
  statusSince: number | null;
  promptedAt: number | null;
  model: string | null;
  /** Prompt-side tokens of the latest main-conversation API call: what the model re-reads each turn. */
  contextTokens: number;
  contextWindow: number | null;
  usage: UsageSummary;
  subagentUsage: UsageSummary;
  subagents: SubagentView[];
  prompts: number;
  toolCalls: number;
  activeTools: ToolActivity[];
  lastPrompt: Wording | null;
  lastReply: Wording | null;
  lastReplyAt: number | null;
  lastActivityAt: number | null;
  transcriptPath: string | null;
}

export interface QuotaLimit {
  kind: string;
  label: Wording;
  percent: number;
  /** ISO timestamp. Null when not known, or when the period this figure was for is over. */
  resetsAt: string | null;
  severity: string | null;
  active: boolean;
}

export interface QuotaView {
  agent: AgentId;
  /** When the figures were true. */
  fetchedAt: number;
  ok: boolean;
  error: Wording | null;
  limits: QuotaLimit[];
  /** Verbatim "% used" lines, shown when the structured report is missing. */
  rawLines: string[];
}

/** Whether an agent's sessions can be read the reliable way. */
export interface SourceHealth {
  agent: AgentId;
  ok: boolean;
  /** What is wrong and what it means; null when `ok`. */
  warning: Wording | null;
}

export interface Snapshot {
  generatedAt: number;
  /** The agents found on this machine, whether or not one is running. */
  agents: AgentId[];
  sessions: SessionView[];
  /** Usage limits, for the agents that make them known. */
  quotas: QuotaView[];
  quotaRefreshing: boolean;
  sources: SourceHealth[];
  settings: { notify: boolean; notifySupported: boolean };
  /**
   * The machine being watched, and the addresses other devices can open the dashboard at (none when
   * LAN access is off). `code` is what they have to type there; null when the reader is such a device.
   */
  host: { name: string; lanUrls: string[]; code: string | null };
  /** Of IDE Manager itself. */
  version: string;
}

/** In bytes. */
export interface Amount {
  used: number;
  total: number;
}

/** How busy the machine being watched is. Sent apart from the snapshot, and only to pages that show it. */
export interface PcStats {
  /** Of all cores together; null until it could be measured. */
  cpuPercent: number | null;
  memory: Amount;
}

export function emptyTokens(): TokenTotals {
  return { input: 0, output: 0, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0 };
}

export function emptyUsage(): UsageSummary {
  return { tokens: emptyTokens(), apiCalls: 0, costUsd: 0, unpricedCalls: 0 };
}

export function addUsage(into: UsageSummary, add: UsageSummary): UsageSummary {
  into.tokens.input += add.tokens.input;
  into.tokens.output += add.tokens.output;
  into.tokens.cacheRead += add.tokens.cacheRead;
  into.tokens.cacheWrite5m += add.tokens.cacheWrite5m;
  into.tokens.cacheWrite1h += add.tokens.cacheWrite1h;
  into.apiCalls += add.apiCalls;
  into.costUsd += add.costUsd;
  into.unpricedCalls += add.unpricedCalls;
  return into;
}
