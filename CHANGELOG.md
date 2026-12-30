# Changelog

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org).

## [Unreleased]

## [0.6.7] - 2026-12-30

### Changed

- With the desktop app, a click on a notification now goes to where the session is open, such as its tab in VS Code, just like a click on it in the widget. The dashboard only opens when the app cannot tell where that is.

### Fixed

- A Claude session was shown as **Done**, with a notification, while subagents or a workflow it had started were still running in the background. It now stays **Running** until they are finished and it has taken up their results, and the notification comes then.

## [0.6.5] - 2026-12-29

### Added

- The desktop widget shows the CPU and RAM use of the PC, above the usage limits. **CPU, RAM** under **Customize** hides it.

## [0.6.4] - 2026-12-29

### Changed

- The icon in the system tray is now the app's own icon, so that it is easy to find among the others. A dot in its corner has the color of the overall state, which used to fill the whole icon.
- Finished sessions are now listed with the one that finished last on top, in the widget, on the dashboard and on the decor screen. They used to be in the order they were opened, so the latest one could end up out of sight. Sessions without a task yet come after them.
- The list of sessions in the desktop widget scrolls, with the wheel or by its bar. It used to end in "+6 more sessions", with no way to see those. **Sessions** under **Customize** now sets how many are in sight at once.

## [0.6.3] - 2026-12-29

### Changed

- A click on a session in the desktop widget now goes to where that session is open: its tab in VS Code, Cursor or another editor made from VS Code, its thread in the Codex app, or the window of its terminal. When the app cannot tell where that is, the dashboard opens with the session's details, as before.

## [0.6.1] - 2026-12-29

### Added

- The desktop widget can be customized too: click the sliders in its top line. It can take on any of the eleven themes of the decor screen, with a clock in the style of each. With **Your own** it has the picture, font and colors of your decor screen, or others just for the widget. Its size, its width, how many sessions it shows, the clock and the usage limits can be set in every theme.

## [0.6.0] - 2026-12-29

### Added

- The decor theme **Your picture** is now **Your own**: under **Customize** ▸ **Design this theme…** you can drag every block where you want it, change its size, font, color and alignment, or hide it. The clock can show seconds, the sessions can have more lines and columns, and the background can be zoomed, shifted, darkened and blurred. You can add a font file of your own. The picture you chose in 0.5.2 is kept.

## [0.5.2] - 2026-12-28

### Added

- An eleventh theme for the decor screen, **Your picture**: any picture from your device as the background, with petals drifting by. Choose it under **Customize**. It stays in that browser and is not sent anywhere.

## [0.5.1] - 2026-12-28

### Fixed

- A Gemini session that was closed in the middle of a turn stayed on the dashboard as **Running** for up to 30 minutes. It now leaves within seconds of Gemini being closed. If another Gemini that was already open keeps running, it can still take until `geminiQuietMinutes`.

## [0.5.0] - 2026-12-28

### Added

- The app finds new versions by itself. It asks before it updates, then downloads the new version, closes and opens again. The menu of the tray icon has **Check for updates** to look right away, and **Check for updates automatically** to switch this off. Version 0.4.0 cannot do this yet, so install this version by hand once.

## [0.4.0] - 2026-12-28

### Added

- Desktop app for Windows. It opens the dashboard in a window of its own instead of the browser, and can start with Windows. Its icon in the system tray has the color of the overall state.
- A widget in that app: a small window that stays on top of the others and shows every session and the usage limits. **Shrink** at the top of the dashboard puts the widget in its place; the arrow or a session in the widget brings the dashboard back. It can be folded to one line, and shown or hidden with the tray icon.
- `IDE-Manager-Setup.exe` installs it, without administrator rights.
- The bottom of the dashboard shows the version and who made the app.

### Removed

- The single executable `IDE-Manager.exe`. Install the app instead; it keeps your settings and signed-in devices. If you have a `monitor.config.json` next to the executable, move it to `%LOCALAPPDATA%\IDE-Manager`.

## [0.3.1] - 2026-12-28

### Security

- The executable could run a program or a command that someone had placed in its folder, often Downloads: a file named like one the app starts (`claude.cmd`, `powershell.exe`), or a `monitor.config.json` with its own `claudeCommand`. Programs are now started by their full path and never from the current folder.
- A session name with control characters could change the console window or stop the app. They are now replaced by spaces.
- A malformed request from another device no longer prints an error trace in the console.

### Changed

- With the executable, `claudeCommand` is only read from `%LOCALAPPDATA%\IDE-Manager\monitor.config.json`. The other keys still work from the file next to the executable. `claudeCommand` must be a command name or a full path; environment variables in it are no longer filled in.
- `claude` runs without a shell unless it is a `.cmd` file, and the notification script is passed to PowerShell as plain text instead of Base64.

## [0.3.0] - 2026-12-28

### Added

- Decor screen: a full-screen clock for a second monitor or a spare tablet. It also shows the date, the PC's processor and memory use, Claude's usage limits with the time they reset, and each session with its model and how full its context is. Open it with the **Decor** button at the top of the dashboard.
- Ten themes for it: flip clock, synthwave, CRT terminal, pixel corner, Nixie tubes, hi-fi, tear-off calendar, orbit, cyberpunk and lantern street. They are laid out for wide screens first, strip displays included, and also fit a phone held upright.
- Sessions can be hidden from the decor screen and shown again, one by one or all together.

## [0.2.0] - 2026-12-27

### Added

- English interface. Switch between English and Vietnamese with the button at the top of the page; notifications and the console window follow.

## [0.1.0] - 2026-12-27

First public release.

### Added

- Live dashboard for Claude Code, Codex and Gemini CLI sessions: status, current activity, tokens, context, subagents.
- Subscription usage limits for Claude and Codex.
- Windows notifications when a session finishes a turn or waits for you.
- Opening the dashboard from other devices on the same network with a 6-digit code.
- Single-file executable for Windows.

[Unreleased]: https://github.com/DucHienIT/ide-manager-ai-agent/compare/v0.6.7...HEAD
[0.6.7]: https://github.com/DucHienIT/ide-manager-ai-agent/compare/v0.6.5...v0.6.7
[0.6.5]: https://github.com/DucHienIT/ide-manager-ai-agent/compare/v0.6.4...v0.6.5
[0.6.4]: https://github.com/DucHienIT/ide-manager-ai-agent/compare/v0.6.3...v0.6.4
[0.6.3]: https://github.com/DucHienIT/ide-manager-ai-agent/compare/v0.6.1...v0.6.3
[0.6.1]: https://github.com/DucHienIT/ide-manager-ai-agent/compare/v0.6.0...v0.6.1
[0.6.0]: https://github.com/DucHienIT/ide-manager-ai-agent/compare/v0.5.2...v0.6.0
[0.5.2]: https://github.com/DucHienIT/ide-manager-ai-agent/compare/v0.5.1...v0.5.2
[0.5.1]: https://github.com/DucHienIT/ide-manager-ai-agent/compare/v0.5.0...v0.5.1
[0.5.0]: https://github.com/DucHienIT/ide-manager-ai-agent/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/DucHienIT/ide-manager-ai-agent/compare/v0.3.1...v0.4.0
[0.3.1]: https://github.com/DucHienIT/ide-manager-ai-agent/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/DucHienIT/ide-manager-ai-agent/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/DucHienIT/ide-manager-ai-agent/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/DucHienIT/ide-manager-ai-agent/releases/tag/v0.1.0
