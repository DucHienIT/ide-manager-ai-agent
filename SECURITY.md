# Security policy

## Reporting a vulnerability

Please do not open a public issue. [Send a private report through GitHub](https://github.com/DucHienIT/ide-manager-ai-agent/security/advisories/new) instead; only the maintainers can read it.

Include the version, the steps to reproduce and the impact. Only the latest version gets fixes.

## What the app protects

The dashboard shows prompts, replies and paths from your sessions, so anyone who can open it can read them.

- **The machine running the app** opens the dashboard at `127.0.0.1` without a code. Every account and program on that machine can do so.
- **Other devices on the network** must enter a 6-digit code. It changes on every start, and wrong tries lead to a temporary lock of up to 1 hour. A device that has entered the code is remembered for 30 days, or until you click **Open from another device** ▸ **Change the code and sign out all devices**.
- **Other websites** cannot read the dashboard: the app refuses requests whose `Host` or `Origin` is not its own.
- **Programs it starts** are `claude`, looked up in PATH, and `cmd`, `powershell` and `taskkill` from the Windows folder. None is taken from the current folder, or from the folder the executable is in unless that folder is in PATH. PowerShell only shows notifications, with the script you can read in [`src/notify.ts`](src/notify.ts).
- **The agents' data** is only read, never changed. The app does not read their credential files, collects no telemetry and sends no data elsewhere.

## Out of scope

- The dashboard uses unencrypted `http`. Someone who can listen in on the network can read its contents and the cookie. On a network you do not trust, run with `--local`.
- Do not expose the app's port to the internet. The 6-digit code is meant for local networks.
- The executable is not code-signed. Only download it from this repo's [Releases](https://github.com/DucHienIT/ide-manager-ai-agent/releases) page.
