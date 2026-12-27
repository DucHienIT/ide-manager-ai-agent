[[Tiếng Việt](README.md)] | [English]

# IDE Manager

### One dashboard for every AI coding agent running on your machine: Claude Code, Codex and Gemini CLI

[![CI](https://github.com/DucHienIT/ide-manager-ai-agent/actions/workflows/ci.yml/badge.svg)](https://github.com/DucHienIT/ide-manager-ai-agent/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/DucHienIT/ide-manager-ai-agent?label=release)](https://github.com/DucHienIT/ide-manager-ai-agent/releases/latest)
[![MIT license](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/dashboard-dark.png">
  <img alt="The IDE Manager dashboard: one session waiting for permission, two running, with usage limits and details of the selected session" src="docs/images/dashboard-light.png">
</picture>

Run a few agents at once and it is easy to lose track: which one is done, and which one is sitting there waiting for you to approve something? IDE Manager puts them all in one place and tells you when it is your turn. The interface is in Vietnamese only for now.

- 🟡 **See at once which session needs you.** The large band on top is yellow when a session is waiting, blue when sessions are running, green when all are idle.
- 🔔 **Windows notifications** when a session finishes or waits for you. Click one to open that session.
- 📊 **Tokens, context and subscription usage limits**, with a warning when the context is nearly full.
- 📱 **Open it on your phone** over the same Wi-Fi, protected by a 6-digit code.
- 🔒 **Read-only.** It never writes to the agents' sessions or settings, and never reads their credential files.

## 🚀 Download

| | For | How |
|---|---|---|
| 📦 **Executable** | Using it right away on Windows | [⬇ **Download IDE-Manager.exe**](https://github.com/DucHienIT/ide-manager-ai-agent/releases/latest/download/IDE-Manager.exe) (about 85 MB) and double-click it |
| 💻 **Source** | Reading or changing the code | See below |

Your browser opens the dashboard, and any agent already used on the machine shows up by itself. Close the console window to stop. Claude Code also needs the `claude` command on your PATH.

> [!NOTE]
> The executable is not code-signed, so Windows may show "Windows protected your PC". Choose **More info** ▸ **Run anyway**. Only download it from this repo's [Releases](https://github.com/DucHienIT/ide-manager-ai-agent/releases) page.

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

## ❓ FAQ

<details>
<summary>Is my data sent anywhere?</summary>

No. The app reads session files and calls the `claude` command on your machine, then shows the result on a web page served from your machine. There is no server, account or telemetry.

</details>

<details>
<summary>Does it use up my tokens or limits?</summary>

No. It sends no requests to any model. Claude's limits come from Claude Code's own `/usage` command, and Codex's are read from its session files.

</details>

<details>
<summary>Can other people on my Wi-Fi see the dashboard?</summary>

Only with the 6-digit code shown on your machine. The dashboard uses unencrypted `http`, so on a public network turn off access from other devices with `IDE-Manager.exe --local` or `npm start -- --local`.

</details>

<details>
<summary>Does it run on macOS or Linux?</summary>

Untested. The app is built and tried on Windows 11. The source may run elsewhere, but notifications and the detection of open Codex sessions only work properly on Windows.

</details>

## 🙌 Contributing

Issues and pull requests in English are welcome; code and comments are already in English. The [user guide](docs/usage.md), [configuration](docs/configuration.md), [architecture](docs/architecture.md), [contributing](CONTRIBUTING.md) and [security](SECURITY.md) pages are in Vietnamese.

## License

[MIT](LICENSE). The bundled Be Vietnam Pro font is under the [SIL Open Font License 1.1](public/fonts/LICENSE.txt).

IDE Manager is an independent project, not affiliated with or endorsed by Anthropic, OpenAI or Google. Claude, Codex and Gemini are trademarks of their respective owners.
