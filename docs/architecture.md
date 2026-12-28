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
| How busy the PC is | Node's `os` | Measured every 2 seconds, and only while a decor screen is open. |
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
src/programs.ts          full paths of the programs the app starts
src/pc.ts                processor and memory use for the decor screen
src/pricing.ts           prices and context window per model
src/jsonl.ts             incremental reader for a growing JSONL file
src/usage.ts             adds up tokens, drops duplicate records
src/claude/              Claude Code source: `claude` command, transcripts, subagents
src/codex/               Codex source: open sessions, rollout reader, usage limits
src/gemini/              Gemini CLI source: finds and reads chat files
public/                  dashboard (plain HTML, CSS and JavaScript) and fonts
public/common.js         what the pages share: DOM helpers, states, the live connection
public/decor.*           decor screen: options, and the `view` its themes draw
public/decor/            a script and a stylesheet per theme
public/decor/kit.js      what the themes share: frame loop, session list, figures
public/decor/lunar.js    Vietnamese lunar date, for the calendar theme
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

## Adding a decor theme

1. Write a function in `public/decor/<theme>.js` that puts its elements into the stage it is given and returns `{ update(view), destroy() }`. `update` is called every second and whenever something changes; `viewOf` in `public/decor.js` shows what is in a `view`. `sessionList` and `gaugeGroups` in `public/decor/kit.js` write the lists for you. `public/decor/nixie.js` is a short example.
2. Style it in `public/decor/<theme>.css` in shares of the stage (`cqw`, `cqh`). Start with 16:9 and 32:9, then see that it also fits a phone held upright. Keep every rule under the theme's own class, since all the stylesheets are loaded together.
3. Add it to `THEMES` in `public/decor.js`. In `public/decor.html`, link its stylesheet and add a choice for it.

Use one font for the whole theme, set once on its outermost element. It has to come with the app, look right as a large clock and as small text, and have all Vietnamese letters. `test/decor.test.ts` checks that a theme names one bundled font and no more.

A theme stays on all day next to other work. Draw as few frames as it can do with, stop when `view.motion` is off, and never let state be told by color alone.

## Adding another agent

1. Write a class that implements `AgentSource` from `src/agent.ts`: list the sessions, their status and details, and usage limits if there are any. `src/gemini/source.ts` is the shortest example.
2. Add the agent's id to `AGENT_IDS` in `src/types.ts`. `npm run typecheck` then points out the missing display name in `src/labels.ts` and the missing line in `src/server.ts` that creates the source.
3. Add a line to `AGENTS` in `public/common.js`, and the robot's colors to `BODIES` in `public/decor/pixel.js`.
4. Write tests with sample session files stripped of anything private. See `test/gemini.test.ts`.
