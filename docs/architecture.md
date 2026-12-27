# Architecture

IDE Manager is a small HTTP server written in TypeScript. It runs directly on Node.js and has no runtime dependencies. Each agent has a *source* (`AgentSource`) that finds and reads its sessions. The `Monitor` combines the sources, detects status changes, and pushes the latest snapshot to the browser over server-sent events (SSE).

```mermaid
flowchart LR
  C[Claude Code] --> CS[src/claude]
  X[Codex] --> XS[src/codex]
  G[Gemini CLI] --> GS[src/gemini]
  CS --> M[monitor.ts]
  XS --> M
  GS --> M
  M --> S[server.ts]
  M --> A[alerts.ts]
  S -->|SSE| B[Browser]
  A --> N[Windows notification]
```

## Where the data comes from

| Data | Source | Notes |
|---|---|---|
| Claude: list, status | `claude agents --json --all` | The way documented by Claude Code. Called every 5 seconds, and at once when the `~/.claude/sessions` folder changes, so a status change shows up after about 0.3 seconds. |
| Claude: tokens, context, current activity | `~/.claude/projects/<project>/<session>.jsonl` | Internal format of Claude Code; may change between releases. Only newly added lines are read. |
| Claude: usage limits | `claude -p /usage --safe-mode ...` | Spends no model tokens. Runs in `%TEMP%\ide-manager-quota-probe`. |
| Codex: open sessions | `~/.codex/thread-writer-locks/` | On Windows, Codex keeps a file here locked for as long as a session is open. The app only tries to read it to see whether it is locked. |
| Codex: status, tokens, context, usage limits, questions | `~/.codex/sessions/<year>/<month>/<day>/rollout-*.jsonl` | Internal format, checked with version 0.180. |
| Gemini: everything | `~/.gemini/tmp/<project>/chats/session-*.jsonl` | Internal format, checked with version 0.50. The status is inferred from the file's contents. |
| Context window per model | `src/pricing.ts` | Read on 2026-12-26. This file also converts tokens to API prices, but the dashboard does not show prices. |

## Code layout

```
src/server.ts            HTTP, live updates (SSE), wires everything together
src/config.ts            configuration, and the values the app saves itself
src/language.ts          the server's texts in both languages
src/network.ts           LAN addresses, Host check, telling this machine from others
src/access.ts            access code for other devices, lock after wrong tries
src/assets.ts            reads dashboard files from public/ or from inside the exe
src/agent.ts             the interface every agent implements (AgentSource)
src/monitor.ts           follows the sessions of all sources, detects status changes
src/alerts.ts            decides when to notify
src/notify.ts            Windows notifications
src/pricing.ts           prices and context window per model
src/jsonl.ts             incremental reader for a growing JSONL file
src/usage.ts             adds up tokens, drops duplicate records
src/claude/              Claude Code source: `claude` command, transcripts, subagents
src/codex/               Codex source: open sessions, rollout reader, usage limits
src/gemini/              Gemini CLI source: finds and reads chat files
public/                  dashboard (plain HTML, CSS and JavaScript) and font
public/i18n.js           the page's language and the button that switches it
scripts/build-exe.ts     packs everything into one exe (Node SEA)
test/                    unit tests, run with node --test
```

## Texts and languages

There is no dictionary file. Every text of the interface is written with its translation beside it, Vietnamese first:

| Where | How |
|---|---|
| `public/*.html` | `data-en="Settings"` on the element that holds the Vietnamese text, `data-en-label` for an `aria-label` |
| `public/*.js` | `t('Cài đặt', 'Settings')` from `public/i18n.js` |
| `src/` | `localized('Tuần này', 'This week')` from `src/language.ts` |

The server sends its texts in both languages and each page picks one, so two devices can use different languages at the same time.

## Adding another agent

1. Write a class that implements `AgentSource` from `src/agent.ts`: list the sessions, their status and details, and usage limits if there are any. `src/gemini/source.ts` is the shortest example.
2. Add the agent's id to `AGENT_IDS` in `src/types.ts`. `npm run typecheck` then points out the missing display name in `src/labels.ts` and the missing line in `src/server.ts` that creates the source.
3. Add a line to `AGENTS` near the top of `public/app.js`.
4. Write tests with sample session files stripped of anything private. See `test/gemini.test.ts`.
