# Security policy

## Reporting a vulnerability

Please do not open a public issue. [Send a private report through GitHub](https://github.com/DucHienIT/ide-manager-ai-agent/security/advisories/new) instead; only the maintainers can read it.

Include the version, the steps to reproduce and the impact. Only the latest version gets fixes.

## What the app protects

The dashboard shows prompts, replies and paths from your sessions, so anyone who can open it can read them.

- **The machine running the app** opens the dashboard at `127.0.0.1` without a code. Every account and program on that machine can do so.
- **Other devices on the network** must enter a 6-digit code. It changes on every start, and wrong tries lead to a temporary lock of up to 1 hour. A device that has entered the code is remembered for 30 days, or until you click **Open from another device** ▸ **Change the code and sign out all devices**.
- **Other websites** cannot read the dashboard: the app refuses requests whose `Host` or `Origin` is not its own.
- **Programs it starts** are `claude`, looked up in PATH, and `cmd`, `powershell` and `taskkill` from the Windows folder (`/bin/ps` on other systems). None is taken from the current folder, or from the folder the executable is in unless that folder is in PATH. PowerShell only shows notifications and looks for running Gemini processes, with the scripts you can read in [`src/notify.ts`](src/notify.ts) and [`src/gemini/processes.ts`](src/gemini/processes.ts).
- **The desktop app** starts only the server it was installed with, by its full path. Its widget can ask it for five things: show the dashboard, show the menu, hide the widget, fit the window to its contents and color the tray icon. The dashboard's window can ask for one: to show the widget in its place. An `ide-manager://` link, which any website can open, can only name a session to show.
- **The agents' data** is only read, never changed. The app does not read their credential files, collects no telemetry and sends no data elsewhere.
- **Updates.** The desktop app asks GitHub for the latest version shortly after it starts and every 6 hours, unless **Check for updates automatically** is off in its menu. Like any website, GitHub sees your IP address; the app sends nothing about you or your sessions. An update is only installed after you agree, and only if it is signed with the maintainers' key for exactly the version it claims to be.

## Out of scope

- The dashboard uses unencrypted `http`. Someone who can listen in on the network can read its contents and the cookie. On a network you do not trust, [allow only your own machine](docs/usage.md#starting-and-stopping).
- Do not expose the app's port to the internet. The 6-digit code is meant for local networks.
- The installer has no Windows code-signing certificate; the signature on updates is a separate one that only the app checks. Only get the installer from this repo's [Releases](https://github.com/DucHienIT/ide-manager-ai-agent/releases) page.
