# IDE Manager

### One dashboard for every AI coding agent running on your machine: Claude Code, Codex and Gemini CLI

[![CI](https://github.com/DucHienIT/ide-manager-ai-agent/actions/workflows/ci.yml/badge.svg)](https://github.com/DucHienIT/ide-manager-ai-agent/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/DucHienIT/ide-manager-ai-agent?label=release)](https://github.com/DucHienIT/ide-manager-ai-agent/releases/latest)
[![MIT license](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/dashboard-dark.png">
  <img alt="The IDE Manager dashboard: one session waiting for permission, two running, with usage limits and details of the selected session" src="docs/images/dashboard-light.png">
</picture>

<table>
<tr>
<td align="center" width="25%"><h3>3</h3>agents on one dashboard<br><sub>Claude Code, Codex, Gemini CLI</sub></td>
<td align="center" width="25%"><h3>1 file</h3>download and double-click<br><sub>nothing to install</sub></td>
<td align="center" width="25%"><h3>~0.3 s</h3>for a status change to show up<br><sub>with Claude Code</sub></td>
<td align="center" width="25%"><h3>0</h3>ads or telemetry<br><sub>everything stays on your machine</sub></td>
</tr>
</table>

Run a few agents at once and it is easy to lose track: which one is done, and which one is sitting there waiting for you to approve something? IDE Manager puts them all in one place and tells you when it is your turn.

- 🟡 **See at once which session needs you.** The large band on top is yellow when a session is waiting, blue when sessions are running, green when all are idle.
- 🔔 **Windows notifications** when a session finishes or waits for you. Click one to open that session.
- 📊 **Tokens, context and subscription usage limits**, with a warning when the context is nearly full.
- 🪟 **A desktop widget** that stays on top of your other windows, with no browser tab to keep open.
- 🎛️ **A decor screen** for the second monitor of a desk or gaming setup, in eleven themes.
- 📱 **Open it on your phone** over the same Wi-Fi, protected by a 6-digit code.
- 🔒 **Read-only.** It never writes to the agents' sessions or settings, and never reads their credential files.

The interface is available in English and Vietnamese. It starts in Vietnamese; click **English** at the top of the page to switch.

## 🪟 Desktop widget

<img alt="The widget: one session waiting for permission, two running, one done, and the Claude usage limits below" src="docs/images/widget.png" width="340">

The app opens the dashboard in a window of its own and puts its icon in the system tray, with a dot that is yellow, blue or green like the dashboard. Click **Shrink** to turn it into the widget, a small window that floats over whatever you are working on. Click a session there to go straight to it, in VS Code, the Codex app or its terminal. Fold the widget down to one line, drag it anywhere, dress it in one of the decor themes, or let it start with Windows. The [user guide](docs/usage.md#desktop-widget) has the details.

## 🎛️ Decor screen

<img alt="The ten themes of the decor screen: Nixie tubes, lantern street, flip clock, synthwave, CRT terminal, pixel corner, hi-fi, tear-off calendar, orbit and cyberpunk" src="docs/images/decor-themes.jpg">

A spare monitor, a small strip display or an old tablet can show the time, how busy your PC is, how much of your Claude limits is left and what your sessions are up to, in a form worth looking at. Click **Decor** at the top of the dashboard and pick a theme. In every one of them, a session that waits for you stands out. Sessions you would rather not see there can be hidden. The [user guide](docs/usage.md#decor-screen) has the details.

## 🚀 Download

| | For | How |
|---|---|---|
| 🪟 **App with the widget** | Everyday use on Windows | [⬇ **Download IDE-Manager-Setup.exe**](https://github.com/DucHienIT/ide-manager-ai-agent/releases/latest/download/IDE-Manager-Setup.exe) (about 25 MB) and run it. No administrator rights needed |
| 💻 **Source** | Reading or changing the code | See below |

Any agent already used on the machine shows up by itself. The app opens the dashboard in its own window; quit it from the tray icon. When there is a new version, it asks whether to update. Run from source, it opens in your browser instead; press `Ctrl+C` to stop. Claude Code also needs the `claude` command on your PATH.

> [!NOTE]
> The installer is not code-signed, so Windows may show "Windows protected your PC". Choose **More info** ▸ **Run anyway**. Only download it from this repo's [Releases](https://github.com/DucHienIT/ide-manager-ai-agent/releases) page.

**From source.** You need [Node.js](https://nodejs.org) 22.18 or later. There is no `npm install` step, because the app has no runtime dependencies.

```
git clone https://github.com/DucHienIT/ide-manager-ai-agent.git
cd ide-manager-ai-agent
npm start
```

## 🤖 What works with each agent

| | Claude Code | Codex | Gemini CLI |
|---|---|---|---|
| **Running / finished** | ✅ | ✅ | ✅ about 8 seconds late |
| **Tells you about permission prompts** | ✅ | ⚠️ a guess only, no notification | ❌ |
| **Tokens and context** | ✅ | ✅ | ✅ |
| **Usage limits** | ✅ | ✅ | ❌ |
| **Checked with version** | 2.1.358 | 0.180 | 0.50 |

Codex and Gemini CLI do not reveal everything about their state, so the app has to infer some of it. See the [known limits](docs/usage.md#known-limits).

## ❓ FAQ

<details>
<summary>Is my data sent anywhere?</summary>

No. The app reads session files and calls the `claude` command on your machine, then shows the result on a web page served from your machine. There is no account or telemetry.

The only thing the app itself fetches from the internet is its own [updates](docs/usage.md#updates), from this repo's releases on GitHub. You can switch that off, and running from source never does it.

</details>

<details>
<summary>Does it use up my tokens or limits?</summary>

No. It sends no requests to any model. Claude's limits come from Claude Code's own `/usage` command, and Codex's are read from its session files.

</details>

<details>
<summary>Can other people on my Wi-Fi see the dashboard?</summary>

Only with the 6-digit code shown on your machine. The dashboard uses unencrypted `http`, so on a public network turn off access from other devices: set `"lan": false` in the [configuration](docs/configuration.md#monitorconfigjson), or from source run `npm start -- --local`.

See also the [security policy](SECURITY.md).

</details>

<details>
<summary>How do I switch the language?</summary>

Click the globe button at the top of the page: **English** or **Tiếng Việt**. Each browser remembers its own choice. On the machine running the app, the button also changes the language of notifications and the console window.

</details>

<details>
<summary>How do I open it on my phone?</summary>

Click **Open from another device** on the dashboard, open the address it shows on your phone, and enter the code. If it does not load, see [troubleshooting](docs/usage.md#troubleshooting).

</details>

<details>
<summary>Does it run on macOS or Linux?</summary>

Untested. The app is built and tried on Windows 11. The source may run on macOS and Linux, but notifications and the detection of open Codex sessions only work properly on Windows.

</details>

<details>
<summary>Can I hand out work to the agents from the dashboard?</summary>

Not yet. This version only watches. The roadmap:

1. ✅ Read-only monitoring
2. A task queue, and handing out work to sessions the app starts itself
3. An IDE shell: embedded terminal and diff view

</details>

<details>
<summary>How do I add another agent?</summary>

Each agent is a class of its own behind one shared interface. The [architecture page](docs/architecture.md#adding-another-agent) walks through it, and pull requests are welcome.

</details>

## 📚 Documentation

- [User guide](docs/usage.md): what everything on the dashboard means, opening it from other devices, troubleshooting
- [Configuration](docs/configuration.md): change the port, hide agents, tune notifications
- [Architecture](docs/architecture.md): where the data comes from, how the code is laid out
- [Changelog](CHANGELOG.md)

## 🙌 Contributing

Found a bug or have an idea? [Open an issue](https://github.com/DucHienIT/ide-manager-ai-agent/issues/new/choose). To change the code, read [CONTRIBUTING.md](CONTRIBUTING.md) first. If the app is useful to you, a ⭐ helps more people find it.

## License

[MIT](LICENSE). The bundled fonts (Be Vietnam Pro, Barlow Condensed, Bitter, Chakra Petch, EB Garamond, Handjet, Philosopher, Tilt Neon and VT323) are under the [SIL Open Font License 1.1](public/fonts/LICENSE.txt).

IDE Manager is an independent project, not affiliated with or endorsed by Anthropic, OpenAI or Google. Claude, Codex and Gemini are trademarks of their respective owners.
