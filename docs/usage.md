# User guide

## Starting and stopping

| | Executable | Source |
|---|---|---|
| Start | Double-click `IDE-Manager.exe` | `npm start` |
| Stop | Close the console window | `Ctrl+C` |
| Allow this machine only | `IDE-Manager.exe --local` | `npm start -- --local` |

The console window shows the address and the access code. Starting the app again while it is running just reopens the dashboard.

## Language

The interface is in English and Vietnamese, and starts in Vietnamese. Click the globe button at the top of the page to switch; it names the other language, **English** or **Tiếng Việt**. On a phone only the globe shows. The page where other devices enter the code has the same switch.

- Each browser remembers its own choice.
- Switching on the machine running the app also changes the language of notifications and the console window, and is kept after a restart. Browsers where nobody has picked a language start in that one.
- Switching on another device changes only that device's page.

## What the dashboard shows

The colored band on top gives the overall state: **yellow** means a session is waiting for you, **blue** means sessions are running, **green** means all are idle. The browser tab's icon changes color with it.

| Item | Meaning |
|---|---|
| **Usage limits** | How much of each subscription limit is used and when it resets, per agent. Claude's figures update every 3 minutes; Codex's are from its latest reply. Gemini CLI does not record its limits, so it has none here. |
| Agent label | Claude, Codex or Gemini. The labels and the agent filter only appear when sessions from at least two agents are open. |
| Status | **Waiting for you** (a permission prompt or a question), **Running**, **Done** (turn finished, ready for more work) or **No task yet**, with how long it has been that way. |
| Order | Sessions waiting for you come first, then running ones, then the rest. A closed session leaves the dashboard at once, except with Gemini (see [known limits](#known-limits)). |
| Text in each row | The latest prompt. Below it, the tool in use (while running) or the first line of the last reply (when finished). |
| Context | The tokens the model re-reads on every call, compared to the model's window. There is a warning from 70%, and from 90% it counts as nearly full. |
| **Tokens out** / **Tokens in** | Totals for the whole session, subagents included. Most input tokens are cache reads. |

Click a session for details: the latest prompt and reply, subagents, tokens by type, PID and transcript path. On a phone, the details open full screen.

## Notifications

A Windows notification appears when a session changes to **Waiting for you**, or when a turn that ran for at least 20 seconds ends. Click it to open the dashboard at that session. Under **Settings** you can turn notifications on or off, send a test one, and switch between light and dark themes.

Notifications appear under the name "Windows PowerShell". If **Send a test notification** shows nothing, check Do not disturb and the notification permission for Windows PowerShell in Windows settings.

## Opening it from other devices

Phones and computers on the same network can open the dashboard at an address like `http://192.168.1.12:4680`. The exact address is in the console window and behind the **Open from another device** button.

- **Access code.** Other devices must enter a 6-digit code. It is shown in the same two places, and only on the machine running the app. That machine itself opens `http://127.0.0.1:4680` without a code.
- **Enter it once.** A device that has entered the code is remembered for 30 days, even when IDE Manager restarts. The code itself changes on every start, so a new device needs the current one.
- **Signing devices out.** Click **Open from another device** ▸ **Change the code and sign out all devices**. Any device with the dashboard open goes back to the code page at once.
- **Wrong codes.** After 5 wrong tries, entering codes is locked for 1 minute. Each further miss doubles the wait, up to 1 hour. The lock applies to all devices together; those already signed in are not affected. Changing the code lifts it.
- **The code does not encrypt the connection.** The dashboard uses `http`, so someone who can listen in on the network can still read it. On public Wi-Fi, run with `--local`.

## Troubleshooting

**Windows blocks the executable ("Windows protected your PC").** The file is not code-signed. Choose **More info** ▸ **Run anyway**, or run from source.

**Another device cannot open the dashboard.**
- On first start, Windows asks whether to allow network access: choose **Allow access**. If you clicked Cancel, open "Allow an app through Windows Firewall" and tick `IDE-Manager.exe` (it may be listed as "Node.js JavaScript Runtime").
- Check that both devices are on the same Wi-Fi. Guest networks usually keep devices from seeing each other.

**Port 4680 is in use by another program.** Change it with `--port 4681`, or set `port` in [`monitor.config.json`](configuration.md).

**No Claude Code sessions show up.** Run `claude agents --json` in a terminal. If the command is not found, add `claude` to your PATH or set its full path as `claudeCommand` in the [configuration](configuration.md).

**`npm start` fails right away.** Check `node --version`; it must be 22.18 or later.

## Known limits

- You cannot hand out work to sessions yet; that is the next step on the roadmap.
- Reading the agents' session files relies on their internal formats, which may change with a new release. With Claude Code, only token counts and texts are affected, not the status. With Codex and Gemini, the status is affected too.
- Codex and Gemini support has been checked by replaying real session files, but not thoroughly with live sessions. If something looks wrong, please [report it](https://github.com/DucHienIT/ide-manager-ai-agent/issues/new/choose).
- **Codex permission prompts** are only guessed, because Codex does not write them to disk. When a command that asked for extra permissions has not moved for 5 seconds, its row notes that it may be waiting for your approval. The status stays **Running** and no notification is sent. Questions that Codex asks you do show correctly as **Waiting for you**.
- **Gemini's status** is inferred, because Gemini CLI does not say which sessions are open. A finished turn shows about 8 seconds late, and a running tool looks the same as one waiting for permission. After you close Gemini, its session only leaves the dashboard after 30 minutes of silence (change this with `geminiQuietMinutes`).
- Only Claude and Codex sessions that are open while the app is running are shown, not ones closed earlier.
- Notifications are Windows-only.
- The context percentage is based on the model's window, not on Claude Code's auto-compact threshold. For a model the app does not know, only the token count is shown.
- Replies in the details view are plain text; Markdown is not rendered.
