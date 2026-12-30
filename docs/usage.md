# User guide

## Starting and stopping

| | App | Source |
|---|---|---|
| Start | **IDE Manager** in the Start menu | `npm start` |
| Stop | Right-click the tray icon or the widget ▸ **Quit** | `Ctrl+C` |
| Allow this machine only | `"lan": false` in the [configuration](configuration.md) | `npm start -- --local` |

The console window shows the address and the access code. The app has no console window; the dashboard shows both behind the **Open from another device** button. Starting it again while it is running just brings back the dashboard. Closing the app's window leaves it running in the system tray.

## Desktop widget

A small window that stays on top of the others. The app starts with the dashboard; click **Shrink** at the top of it to have the widget in its place. Its top line has the overall state in words and in the same colors as [the dashboard](#what-the-dashboard-shows). Below it are your sessions, those that need you first and the finished ones by how recently they finished, each with how long it has been that way and how full its context is (`ctx`), then the CPU and RAM use of the PC, and the usage limits with the time they reset.

| To | Do this |
|---|---|
| Move it | Drag it by its top line. It comes back where you left it. |
| Go back to the dashboard | Click the arrow in the top line. The widget makes way for it. |
| Go to a session | Click it. See [going to a session](#going-to-a-session). |
| See more sessions | Scroll the list, or drag the bar on its right. When another session needs you, the list goes back to the top once the pointer has left it. |
| Change how it looks | Click the sliders in the top line. See [customizing the widget](#customizing-the-widget). |
| Fold it to one line | Click **⌃**. In the lower half of the screen it folds downwards. |
| Show it or put it away | Click the tray icon. **✕** also puts it away. |
| Let other windows cover it | Right-click it ▸ **Always on top** |
| Start the app when you sign in | Right-click it ▸ **Start with Windows** |
| Look for a new version | Right-click it ▸ **Check for updates**. See [updates](#updates). |

- **Tray icon.** It is the app's icon with a dot in the color of the overall state, also while the widget is hidden. Without open sessions there is no dot. If you do not see it, it is behind the **^** next to the clock; drag it out to keep it in view.
- **Notifications** go to the session itself, such as its tab in VS Code. See [going to a session](#going-to-a-session).
- **Language** follows the dashboard in the app's window, not the one in your browser. So does light or dark, in the **Default** theme.
- **Together with `npm start`.** If that is already running, the app shows what it serves, and takes over when you stop it. The `IDE-Manager.exe` of versions up to 0.3.1 has no widget, so close it first.

### Going to a session

A click on a session in the widget, or on a notification, brings up the place where it is open:

| Session | What comes up |
|---|---|
| Claude Code or Codex in VS Code, or in an editor made from it (Cursor, Windsurf, Antigravity, VSCodium) | The window of its project, with the session's tab in front |
| Codex app | The session's thread |
| Claude Code in a terminal | The window of the terminal |
| Any other, such as Gemini CLI or Codex in a terminal | The dashboard, with the session's details |

- **The first time**, the editor asks whether the extension may open the link. Tick **Do not ask me again for this extension** and choose **Open**.
- In a terminal with several tabs you still have to pick the tab yourself.
- The dashboard also opens when the session's window cannot be found. To see the details of any session, click the arrow in the top line and then the session.

### Customizing the widget

Click the sliders in the widget's top line. The settings unfold below it, and every change shows right away. **Done** or **Esc** closes them.

| Setting | Use |
|---|---|
| Theme | **Default**, or one of the eleven themes of the [decor screen](#decor-screen). The widget keeps its sessions and limits and takes on the colors, the font and the clock of the theme. Nothing in it moves, so it takes nothing from a game. |
| Size, Width | From 80 to 160 %, and from 280 to 560 px. A wider widget has room for longer session names. |
| Sessions | How many are in sight at once, from 1 to 12. Scroll the list or drag its bar to see the others. |
| Clock, CPU and RAM, Usage limits | Shows or hides them. Every theme but **Default** starts with a clock. |

In the theme **Your own**, the widget has the picture, the font and the colors that you picked for the decor screen, and follows them when they change. Pick others here and they apply to the widget alone. You can also zoom the picture, shift it, blur it, and set how strong the shade behind the text is. As on the decor screen, your files stay in that browser and are not sent anywhere.

**Reset** puts everything but the theme and your files back to how it was.

## Updates

The app looks for a new version shortly after it starts and then every 6 hours. When there is one, it asks whether to update:

- **Update** downloads the new version. The app then closes, installs it and opens again. Your AI sessions keep running, and your settings and signed-in devices are kept.
- **Not now** leaves things as they are. The app asks again the next time it starts. Until then, right-click the tray icon ▸ **Update to ...**.

To look right away, right-click the tray icon ▸ **Check for updates**. To stop the app from looking by itself, untick **Check for updates automatically** there.

Version 0.4.0 and older cannot update themselves. [Download the installer](https://github.com/DucHienIT/ide-manager-ai-agent/releases/latest) and run it once. A copy that runs from source is updated with `git pull`.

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
| Status | **Waiting for you** (a permission prompt or a question), **Running**, **Done** (turn finished, ready for more work) or **No task yet**, with how long it has been that way. A Claude session also counts as running while it waits for subagents or a workflow in the background, but not for background commands, since a dev server would run forever. |
| Order | Sessions waiting for you come first, then running ones, then finished ones with the latest on top, and at the end those without a task yet. A closed session leaves the dashboard at once, except with Gemini (see [known limits](#known-limits)). |
| Text in each row | The latest prompt. Below it, the tool in use (while running) or the first line of the last reply (when finished). |
| Context | The tokens the model re-reads on every call, compared to the model's window. There is a warning from 70%, and from 90% it counts as nearly full. |
| **Tokens out** / **Tokens in** | Totals for the whole session, subagents included. Most input tokens are cache reads. |

Click a session for details: the latest prompt and reply, subagents, tokens by type, PID and transcript path. On a phone, the details open full screen.

## Decor screen

A picture for a second monitor: a large clock with the date, your sessions, and a few figures. Click **Decor** at the top of the dashboard to switch to it, and **Dashboard** to come back. The buttons appear when you move the mouse or touch the screen, and hide after 3 seconds.

| Theme | What it shows |
|---|---|
| **Flip clock** | Two large flaps for the time, and a small departure board with a row per session. |
| **Synthwave** | Each session is a lane towards the horizon, with traffic on it while the session runs. The sun goes down as your usage limit fills up. |
| **Terminal CRT** | An old tube screen. It is green while nothing needs you and turns amber when a session is waiting. |
| **Pixel corner** | Each session is a robot at a desk: it types while running, raises a hand when waiting for you, and sleeps when done. The sky follows the time of day. |
| **Nixie tubes** | Hours, minutes and seconds glow in glass tubes on a wooden shelf. |
| **Hi-fi** | The front of a stereo. CPU and RAM are two needle meters, and the sessions are the tracks: playing, paused until you come, or stopped. |
| **Tear-off calendar** | A page a day with the Vietnamese lunar date, red on Sundays, torn off at midnight. The sessions are the to-do list beside it. |
| **Orbit** | Each session is a planet, larger the fuller its context is. The outer ring is a clock. |
| **Cyberpunk** | CPU and RAM as curves over the last 3 minutes, and a radar on which a session moves to the centre as its context fills up. |
| **Lantern street** | Each session is a lantern over a street by the river. It swings when it waits for you. |
| **Your own** | A picture of your own with everything else over it, where and how you want it. See [Designing your own theme](#designing-your-own-theme). |

All of them show the same things:

- **PC**: CPU and RAM of the machine running IDE Manager, also when you look from another device. CPU is the use of all cores together, averaged over 2 seconds. Task Manager may show a slightly different number, because it also takes the clock speed into account.
- **Claude**: how much of its usage limits is used up, and when each starts over. Up to three are shown, the fullest ones. If only Codex reports limits, they take this place.
- **Sessions**: what each is doing and for how long, its model, and how full its context is (`ctx`). A phone held upright has less room, so some themes leave out the model there.

**Customize** has the theme and these options. Each browser remembers its own.

| Option | Use |
|---|---|
| Brightness | Dims the whole picture, for a dark room. |
| PC stats | Hides CPU and RAM. |
| Session names | When off, only the agent's name shows. Prompts and replies are never on this screen. |
| Motion | When off, nothing moves except the time, which leaves the graphics card to a game. |
| Keep the screens on | Stops the monitors from turning off. Windows does this for all monitors together, so it is off at first. |

- **Hiding sessions.** Click **Sessions** for a list with a **Hide** or **Unhide** button on each, and one button for all of them. A hidden session also no longer makes the screen say that something is waiting for you. It stays on the dashboard and still sends notifications. Sessions you open later do appear.
- **On a second monitor.** Click **Customize** ▸ **Move to a window of its own**, drag that window to the other monitor, then press **F** for full screen. The dashboard stays open where it was.
- **On a tablet or phone.** Open `http://<address>:4680/decor` and enter the code once. To bookmark one theme, add `?theme=` and its name: `flip`, `neon`, `terminal`, `pixel`, `nixie`, `hifi`, `calendar`, `orbit`, `hud`, `lantern` or `photo`. Browsers do not let a page keep the screen on over `http`, so turn off auto-lock on the device itself.
- **Keys.** **1** to **9** and **0** pick one of the first ten themes, **←** and **→** go through them, **F** switches full screen.
- **OLED screens.** The whole picture shifts by a few pixels every minute to lower the risk of burn-in. It does not remove that risk, so let the screen turn off when you are away. The tear-off calendar is bright all over, which makes it a poor choice for an OLED screen or a dark room.

### Designing your own theme

Pick the theme **Your own**, then **Customize** ▸ **Design this theme…**. The screen now shows everything that can appear, with samples where you have too few sessions, and a panel with the settings. **Done** or **Esc** closes it.

- **Moving.** Drag a block: clock, date, status, PC, limits or sessions. It is pulled to the margins, the middle and the other blocks; hold **Alt** to move it freely. The arrow keys move the picked block a little, with **Shift** more.
- **Size.** Drag the dot at the corner of a block. The PC, limits and sessions blocks have a second dot for their width.
- **Each block** can be hidden, and has its own font, bold, color, alignment and shade behind the text. The clock can show seconds; the sessions can have 1 to 8 lines and 1 to 3 columns.
- **Background.** Choose a picture, zoom in, shift it, darken or blur it. On a 32:9 strip it can fill the whole screen instead of the middle.
- **General.** The font and colors of everything that has none of its own, and petals, snow or nothing drifting by. Next to the nine fonts of the app you can add a font file of yours (TTF, OTF, WOFF or WOFF2).
- **Going back.** **Undo** or **Ctrl+Z** takes back one step at a time. The button beside it resets the block, the background or everything; your picture and font stay.

A normal monitor, a 32:9 strip and an upright phone each keep their own arrangement; fonts and colors are the same on all of them. Everything is saved in that browser only and nothing is sent anywhere, so the desktop app and each device have a design of their own.

## Notifications

A Windows notification appears when a session changes to **Waiting for you**, or when a turn that ran for at least 20 seconds ends. Click it to go to that session: with the desktop app [where it is open](#going-to-a-session), otherwise on the dashboard. Under **Settings** you can turn notifications on or off, send a test one, and switch between light and dark themes.

Notifications appear under the name "Windows PowerShell". If **Send a test notification** shows nothing, check Do not disturb and the notification permission for Windows PowerShell in Windows settings.

## Opening it from other devices

Phones and computers on the same network can open the dashboard at an address like `http://192.168.1.12:4680`. The exact address is in the console window and behind the **Open from another device** button.

- **Access code.** Other devices must enter a 6-digit code. It is shown in the same two places, and only on the machine running the app. That machine itself opens `http://127.0.0.1:4680` without a code.
- **Enter it once.** A device that has entered the code is remembered for 30 days, even when IDE Manager restarts. The code itself changes on every start, so a new device needs the current one.
- **Signing devices out.** Click **Open from another device** ▸ **Change the code and sign out all devices**. Any device with the dashboard open goes back to the code page at once.
- **Wrong codes.** After 5 wrong tries, entering codes is locked for 1 minute. Each further miss doubles the wait, up to 1 hour. The lock applies to all devices together; those already signed in are not affected. Changing the code lifts it.
- **The code does not encrypt the connection.** The dashboard uses `http`, so someone who can listen in on the network can still read it. On public Wi-Fi, [allow this machine only](#starting-and-stopping).

## Troubleshooting

**Windows blocks the download ("Windows protected your PC").** The file is not code-signed. Choose **More info** ▸ **Run anyway**, or run from source.

**An update fails.** Quit the app, then [download the installer](https://github.com/DucHienIT/ide-manager-ai-agent/releases/latest) and run it. Your settings are kept.

**Another device cannot open the dashboard.**
- On first start, Windows asks whether to allow network access: choose **Allow access**. If you clicked Cancel, open "Allow an app through Windows Firewall" and tick `ide-manager-server.exe` (it may be listed as "Node.js JavaScript Runtime").
- Check that both devices are on the same Wi-Fi. Guest networks usually keep devices from seeing each other.

**Port 4680 is in use by another program.** Change it with `--port 4681`, or set `port` in [`monitor.config.json`](configuration.md).

**No Claude Code sessions show up.** Run `claude agents --json` in a terminal. If the command is not found, add `claude` to your PATH or set its full path as `claudeCommand` in the [configuration](configuration.md).

**`npm start` fails right away.** Check `node --version`; it must be 22.18 or later.

## Known limits

- You cannot hand out work to sessions yet; that is the next step on the roadmap.
- Reading the agents' session files relies on their internal formats, which may change with a new release. With Claude Code, that affects token counts and texts, and whether a session still waits for subagents in the background, but not the rest of its status. With Codex and Gemini, all of the status is affected.
- **Claude's background subagents** end with a note in the session's file. Should that note be missing, the session shows as **Running** until nothing has come from its subagents for 20 minutes.
- Codex and Gemini support has been checked by replaying real session files, but not thoroughly with live sessions. If something looks wrong, please [report it](https://github.com/DucHienIT/ide-manager-ai-agent/issues/new/choose).
- **Codex permission prompts** are only guessed, because Codex does not write them to disk. When a command that asked for extra permissions has not moved for 5 seconds, its row notes that it may be waiting for your approval. The status stays **Running** and no notification is sent. Questions that Codex asks you do show correctly as **Waiting for you**.
- **Gemini's status** is inferred, because Gemini CLI does not say which sessions are open. A finished turn shows about 8 seconds late, and a running tool looks the same as one waiting for permission. After you close Gemini, its session leaves the dashboard within seconds, unless another Gemini that was already open keeps running: the app cannot tell which of the two was closed, so the session stays until 30 minutes of silence (change this with `geminiQuietMinutes`). The same goes for sessions of the VS Code extension.
- Only Claude and Codex sessions that are open while the app is running are shown, not ones closed earlier.
- Notifications and the widget are Windows-only.
- A session in an editor window that shows a multi-root workspace opens in a new window of its folder when you click it in the widget: editors do not tell which workspace a folder belongs to.
- The context percentage is based on the model's window, not on Claude Code's auto-compact threshold. For a model the app does not know, only the token count is shown.
- Replies in the details view are plain text; Markdown is not rendered.
