// Subagent transcripts live beside the main one, under <project>/<sessionId>/subagents/agent-<id>.jsonl,
// each with a small agent-<id>.meta.json describing the task.

import fsp from 'node:fs/promises';
import path from 'node:path';
import { addUsage, emptyUsage, type SubagentView, type UsageSummary } from '../types.ts';
import { TranscriptTail } from './transcript.ts';

interface Meta {
  type: string | null;
  description: string | null;
  model: string | null;
  finished: boolean;
  /** The parent's tool call that launched this subagent. */
  toolUseId: string | null;
}

interface Entry {
  id: string;
  tail: TranscriptTail;
  metaFile: string;
  metaMtimeMs: number;
  meta: Meta;
}

const NO_META: Meta = { type: null, description: null, model: null, finished: false, toolUseId: null };
const MAX_DEPTH = 3;
const RECENT_WRITE_MS = 120_000;
const MAX_LISTED = 40;

function text(v: unknown): string | null {
  return typeof v === 'string' && v.trim() ? v.trim() : null;
}

async function readMeta(file: string): Promise<Meta> {
  try {
    const raw: unknown = JSON.parse(await fsp.readFile(file, 'utf8'));
    if (typeof raw !== 'object' || raw === null) return NO_META;
    const m = raw as Record<string, unknown>;
    return {
      type: text(m.agentType),
      description: text(m.description),
      model: text(m.model),
      finished: m.finished === true,
      toolUseId: text(m.toolUseId),
    };
  } catch {
    return NO_META;
  }
}

async function listTranscripts(dir: string, depth: number): Promise<string[]> {
  let entries;
  try {
    entries = await fsp.readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const found: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (depth < MAX_DEPTH && entry.name !== 'tool-results') found.push(...(await listTranscripts(full, depth + 1)));
    } else if (entry.name.endsWith('.jsonl')) {
      found.push(full);
    }
  }
  return found;
}

export class SubagentTracker {
  private readonly dir: string;
  private readonly entries = new Map<string, Entry>();

  /** @param dir the session's own folder: <project>/<sessionId> */
  constructor(dir: string) {
    this.dir = dir;
  }

  get count(): number {
    return this.entries.size;
  }

  async poll(): Promise<boolean> {
    let changed = false;
    for (const file of await listTranscripts(this.dir, 0)) {
      let entry = this.entries.get(file);
      if (!entry) {
        entry = {
          id: path.basename(file, '.jsonl').replace(/^agent-/, ''),
          tail: new TranscriptTail(file, { subagent: true }),
          metaFile: file.replace(/\.jsonl$/, '.meta.json'),
          metaMtimeMs: -1,
          meta: NO_META,
        };
        this.entries.set(file, entry);
        changed = true;
      }
      if (await entry.tail.poll()) changed = true;
      const metaMtimeMs = await fsp.stat(entry.metaFile).then(
        s => s.mtimeMs,
        () => -1,
      );
      if (metaMtimeMs !== entry.metaMtimeMs) {
        entry.metaMtimeMs = metaMtimeMs;
        entry.meta = metaMtimeMs < 0 ? NO_META : await readMeta(entry.metaFile);
        changed = true;
      }
    }
    return changed;
  }

  /** When any of them last wrote something. */
  get lastActivityAt(): number | null {
    let last: number | null = null;
    for (const { tail } of this.entries.values()) {
      const at = tail.state.lastActivityAt;
      if (at !== null && at > (last ?? 0)) last = at;
    }
    return last;
  }

  /** Whether Claude Code has noted that this subagent is done. The note goes away when the subagent is resumed. */
  finished(id: string): boolean {
    for (const entry of this.entries.values()) if (entry.id === id) return entry.meta.finished;
    return false;
  }

  total(): UsageSummary {
    const sum = emptyUsage();
    for (const entry of this.entries.values()) addUsage(sum, entry.tail.state.usage.summary);
    return sum;
  }

  /**
   * @param pendingToolIds the parent's tool calls that have not returned: a foreground subagent
   *   is running exactly as long as the call that launched it is pending.
   * @param background the ones known to run in the background, and whether they still do. The rest,
   *   such as a workflow's, count as running while they write.
   */
  views(pendingToolIds: ReadonlySet<string>, background: ReadonlyMap<string, boolean>, now: number): SubagentView[] {
    const views: SubagentView[] = [];
    for (const { id, tail, meta } of this.entries.values()) {
      const lastActivityAt = tail.state.lastActivityAt;
      const launchedByPendingCall = meta.toolUseId !== null && pendingToolIds.has(meta.toolUseId);
      const wroteRecently = lastActivityAt !== null && now - lastActivityAt < RECENT_WRITE_MS;
      views.push({
        id,
        type: meta.type,
        description: meta.description,
        model: tail.state.model ?? meta.model,
        state: !meta.finished && (launchedByPendingCall || (background.get(id) ?? wroteRecently)) ? 'running' : 'finished',
        usage: tail.state.usage.summary,
        lastActivityAt,
      });
    }
    views.sort((a, b) => Number(b.state === 'running') - Number(a.state === 'running') || (b.lastActivityAt ?? 0) - (a.lastActivityAt ?? 0));
    return views.slice(0, MAX_LISTED);
  }
}
