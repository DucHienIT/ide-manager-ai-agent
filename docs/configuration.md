# Configuration

The app works without any configuration. When a value is set in more than one place, the order of precedence is: command-line options, the `PORT` environment variable, `monitor.config.json`, the default.

## Command-line options

These work with `npm start -- ...`. The app takes none; use the file below.

| Option | Effect |
|---|---|
| `--port 4681` | Use another port |
| `--local` | Only this machine can open the dashboard |
| `--lan` | Let devices on the same network open it, even if the config file sets `lan` to `false` |
| `--no-open` | Do not open the browser |
| `--open` | Open the browser. Already on for `npm start` |

`npm run serve` is the same as `npm start`, without opening the browser.

## monitor.config.json

Create this file in the root of the source tree. With the app, put it in `%LOCALAPPDATA%\IDE-Manager`. Every key is optional; the defaults are shown below. Restart the app after changing it.

```json
{
  "lan": true,
  "port": 4680,
  "agents": ["claude", "codex", "gemini"],
  "claudeCommand": "claude",
  "listIntervalMs": 5000,
  "quotaIntervalSec": 180,
  "geminiQuietMinutes": 30,
  "notify": { "minBusySeconds": 20, "settleMs": 2500 }
}
```

| Key | Meaning |
|---|---|
| `lan` | Set to `false` so that only this machine can open the dashboard. |
| `port` | The dashboard's port. |
| `agents` | Which agents to watch. One that was never used on this machine is skipped anyway, so change this only to hide some. |
| `claudeCommand` | How to run Claude Code: a command name or a full path. |
| `listIntervalMs` | Time between two checks of the session list, at least 500. Most status changes are picked up at once, without waiting for this. |
| `quotaIntervalSec` | Time between two checks of the usage limits. Set to `0` to check only when you click **Refresh**. |
| `geminiQuietMinutes` | How long a Gemini session can be silent before it leaves the dashboard. A session also leaves once no Gemini process is running that could have written it; this covers the other cases, such as one of two open sessions being closed. |
| `notify.minBusySeconds` | A turn shorter than this ends without a notification. |
| `notify.settleMs` | How long a session must stay idle before it is reported as finished. This avoids a false report when it goes straight on to queued work. |

## Environment variables

| Variable | Effect |
|---|---|
| `PORT` | Use another port |
| `CLAUDE_CONFIG_DIR` | Claude Code's data folder, `~/.claude` by default |
| `CODEX_HOME` | Codex's data folder, `~/.codex` by default |
| `GEMINI_CLI_HOME` | The folder that contains `.gemini`, your home folder by default |

## What the app saves

The app saves the notification setting, the language and the key that remembers signed-in devices in `settings.json`. That file is in `data/` when running from source, and in `%LOCALAPPDATA%\IDE-Manager` when running the app. If you delete it, every device has to enter the code again.

The app also keeps the place of its windows, whether the widget is always on top and whether to check for updates in `%APPDATA%\io.github.duchienit.ide-manager`.

The language has no key in `monitor.config.json`; change it with the button at the top of the page.
