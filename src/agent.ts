// What the monitor needs to know about an AI tool. One AgentSource per tool: to support another
// one, implement this interface and add it to the list in server.ts.

import type { AgentId, QuotaView, SessionStatus, SessionView, SourceHealth } from './types.ts';

/** The part of a session's view that its source fills in; the monitor adds the rest. */
export type SessionDetails = Omit<SessionView, 'key' | 'agent' | 'status' | 'statusSince'>;

export interface AgentSession {
  /** Unique across agents, and the same for as long as the conversation exists. */
  readonly key: string;
  readonly status: SessionStatus;
  /** When that status began; null when the tool leaves no trace of it. */
  readonly statusSince: number | null;
  /** Reads what the tool has written since the last call. May change the status. */
  poll(now: number): Promise<void>;
  /** @param status as shown on the board. */
  details(status: SessionStatus, now: number): SessionDetails;
}

export interface AgentSource {
  readonly agent: AgentId;
  /** Whether the tool has ever been used on this machine. Checked often, so it must be cheap. */
  installed(): boolean;
  /** Watched for changes so that a status flip shows up at once instead of at the next poll. */
  readonly watchDir: string | null;
  /**
   * The sessions that are open now; one that is missing, or `ended`, leaves the board at once.
   * Returns the same object for a session as last time. Never rejects.
   */
  list(now: number): Promise<AgentSession[]>;
  health(): SourceHealth;
  /** The last known usage limits; null for a tool that does not make them known. */
  quota(now: number): QuotaView | null;
  /** Asks for new figures. Never rejects. */
  refreshQuota(now: number): Promise<void>;
}
