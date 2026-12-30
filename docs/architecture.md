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
  S -->|SSE| W[Desktop app]
  A --> N[Windows notification]
```

## Where the data comes from

| Data | Source | Notes |
|---|---|---|
| Claude: list, status | `claude agents --json --all` | The way documented by Claude Code. Called every 5 seconds, and at once when the `~/.claude/sessions` folder changes, so a status change shows up after about 0.3 seconds. |
| Claude: tokens, context, current activity, subagents and workflows in the background | `~/.claude/projects/<project>/<session>.jsonl` | Internal format of Claude Code; may change between releases. Only newly added lines are read. |
| Claude: usage limits | `claude -p /usage --safe-mode ...` | Spends no model tokens. Runs in `%TEMP%\ide-manager-quota-probe`. |
| Codex: open sessions | `~/.codex/thread-writer-locks/` | On Windows, Codex keeps a file here locked for as long as a session is open. The app only tries to read it to see whether it is locked. |
| Codex: status, tokens, context, usage limits, questions | `~/.codex/sessions/<year>/<month>/<day>/rollout-*.jsonl` | Internal format, checked with version 0.180. |
| Gemini: open sessions | The system's process list (`Win32_Process` through PowerShell, `ps` elsewhere) | Read only when a session is new or its process is gone. |
| Gemini: everything else | `~/.gemini/tmp/<project>/chats/session-*.jsonl` | Internal format, checked with version 0.50. The status is inferred from the file's contents. |
| How busy the PC is | Node's `os` | Measured every 2 seconds, and only while a decor screen or the unfolded widget asks for it. |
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
src/desktop.ts           the server's side of the desktop app
src/programs.ts          full paths of the programs the app starts
src/pc.ts                processor and memory use for the decor screen and the widget
src/pricing.ts           prices and context window per model
src/jsonl.ts             incremental reader for a growing JSONL file
src/usage.ts             adds up tokens, drops duplicate records
src/claude/              Claude Code source: `claude` command, transcripts, subagents
src/codex/               Codex source: open sessions, rollout reader, usage limits
src/gemini/              Gemini CLI source: finds and reads chat files, looks for running processes
public/                  dashboard (plain HTML, CSS and JavaScript) and fonts
public/common.js         what the pages share: DOM helpers, states, the live connection
public/widget.*          the desktop app's widget
public/widget-look.js    what can be set about its look (no DOM)
public/widget-panel.js   the panel that sets it
public/widget-themes.css its looks, one for every theme of the decor screen
public/decor.*           decor screen: options, and the `view` its themes draw
public/decor/            a script and a stylesheet per theme
public/decor/kit.js      what the themes share: frame loop, session list, figures
public/decor/photo.js    the theme people design themselves; layout.js, editor.js and own.js belong to it
public/decor/layout.js   its design: defaults, what may be changed, where blocks stand (no DOM)
public/decor/editor.js   arranging it on the screen
public/decor/controls.js sliders, switches and file pickers for that and for the widget's panel
public/decor/own.js      the picture and font for it and for the widget, kept in the browser
public/decor/lunar.js    Vietnamese lunar date, for the calendar theme
public/i18n.js           the page's language and the button that switches it
scripts/build-exe.ts     packs the server into one exe (Node SEA)
scripts/build-app.ts     builds the desktop app's installer, with that exe inside
scripts/sign-app.ts      signs the installer for the app's updater
desktop/                 the desktop app (Rust, Tauri)
test/                    unit tests, run with node --test
```

## The desktop app

`desktop/` is a small [Tauri](https://tauri.app) program. It has the windows, the tray icon and the menu; everything they show is a page from `public/`, served by the same server as always.

| File | What it does |
|---|---|
| `src/server.rs` | Starts the server with `--desktop` and starts it again if it dies. |
| `src/widget.rs` | The widget's window: its place, and its size, which the page asks for. |
| `src/dashboard.rs` | The dashboard's window, and `ide-manager://` links. |
| `src/session.rs` | Goes to where a session is open when it, or a notification about it, is clicked. |
| `src/tray.rs` | The tray icon and the menu. |
| `src/update.rs` | Looks for a new version, asks, and installs it. |
| `capabilities/` | Which commands each page may call. The dashboard's has only one, to make way for the widget. |

- **Finding the server.** With `--desktop` the server writes one line of JSON to its stdout: `{"origin": "http://127.0.0.1:4680"}`, or `{"error": "..."}` in words for the user. If another copy already serves the dashboard, it gives that copy's address and leaves; the app then waits for that copy to go away and starts its own.
- **Ending together.** The server ends when its stdin closes. Windows closes it with the app, even after a crash.
- **Updates.** Installed copies read `latest.json` from the latest GitHub release: its version, the address of the installer and the installer's signature. The public key and the address of that file are in `tauri.conf.json`. `requireSignedVersion` makes the signature cover the version too, so that a changed `latest.json` cannot pass an old installer off as a new one. The server is stopped before the installer starts, because Windows does not replace a program that is running. The pages have no part in this.
- **Going to a session.** The widget's page hands over the session's id, process, folder and `entrypoint`. From the process the app works its way up to the editor or terminal it runs in, and only starts an editor it knows by name, by the full path of the running one. An editor hands a link like `vscode://anthropic.claude-code/open?session=<id>` to whichever of its windows has the focus, so the app first has it open the folder, which brings up the right window, and sends the link once that is in front. It knows that window by the project in its title, because after a click on a notification another window of the editor may be in front. The extension then shows the tab that is already there. The app does this and not the server, because Windows lets only the program that was just clicked bring another one to the front.
- **Links.** A notification opens `ide-manager://open?s=<session key>`, which the installer registers. Any web page can open such a link, so all it can do is name a session. The app goes to where that session is open. It knows the open sessions from the widget's page, which tells it whenever they change, also while the widget is hidden. If it does not know the session or cannot find its window, the dashboard opens.

## Texts and languages

There is no dictionary file. Every text of the interface is written with its translation beside it, Vietnamese first:

| Where | How |
|---|---|
| `public/*.html` | `data-en="Settings"` on the element that holds the Vietnamese text, `data-en-label` for an `aria-label` |
| `public/*.js` | `t('Cài đặt', 'Settings')` from `public/i18n.js` |
| `src/` | `localized('Tuần này', 'This week')` from `src/language.ts` |
| `desktop/src/` | `language.say("Thoát", "Quit")` from `tray.rs` |

The server sends its texts in both languages and each page picks one, so two devices can use different languages at the same time.

## Adding a decor theme

1. Write a function in `public/decor/<theme>.js` that puts its elements into the stage it is given and returns `{ update(view), destroy() }`. `update` is called every second and whenever something changes; `viewOf` in `public/decor.js` shows what is in a `view`. `sessionList` and `gaugeGroups` in `public/decor/kit.js` write the lists for you. `public/decor/nixie.js` is a short example.
2. Style it in `public/decor/<theme>.css` in shares of the stage (`cqw`, `cqh`). Start with 16:9 and 32:9, then see that it also fits a phone held upright. Keep every rule under the theme's own class, since all the stylesheets are loaded together.
3. Add it to `THEMES` in `public/decor.js`. In `public/decor.html`, link its stylesheet and add a choice for it.
4. Give the widget a look to go with it: a block of colors, the same font and a clock in `public/widget-themes.css`, its name in `LOOKS` in `public/widget-look.js`, and a choice in `public/widget.html`. `test/widget.test.ts` checks that both screens offer the same themes.

Use one font for the whole theme, set once on its outermost element. It has to come with the app, look right as a large clock and as small text, and have all Vietnamese letters. `test/decor.test.ts` checks that a theme names one bundled font and no more. The theme people design themselves is the exception: the fonts it offers are listed in `layout.js`.

A theme stays on all day next to other work. Draw as few frames as it can do with, stop when `view.motion` is off, and never let state be told by color alone.

## Adding another agent

1. Write a class that implements `AgentSource` from `src/agent.ts`: list the sessions, their status and details, and usage limits if there are any. `src/gemini/source.ts` is the shortest example.
2. Add the agent's id to `AGENT_IDS` in `src/types.ts`. `npm run typecheck` then points out the missing display name in `src/labels.ts` and the missing line in `src/server.ts` that creates the source.
3. Add a line to `AGENTS` in `public/common.js`, and the robot's colors to `BODIES` in `public/decor/pixel.js`.
4. Write tests with sample session files stripped of anything private. See `test/gemini.test.ts`.
