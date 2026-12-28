# Contributing to IDE Manager

Thanks for your interest! By taking part, you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md). Please report security vulnerabilities privately as described in [SECURITY.md](SECURITY.md), not in a public issue.

## Bugs and ideas

[Open an issue](https://github.com/DucHienIT/ide-manager-ai-agent/issues/new/choose) and fill in the form. For a larger change, please open an issue to discuss it before writing code.

Screenshots of the dashboard, logs and session files usually contain your prompts, paths and source code. Hide those parts or replace them with made-up data before posting.

## Setting up

You need Node.js 22.18 or later.

```
git clone https://github.com/DucHienIT/ide-manager-ai-agent.git
cd ide-manager-ai-agent
npm ci               # development tools: TypeScript, esbuild
npm run serve        # run without opening the browser
npm test             # unit tests
npm run typecheck    # type check
```

Node runs the TypeScript files directly, so there is no build step. After a change in `src/`, restart the app; after a change in `public/`, reload the page. See the [architecture page](docs/architecture.md) for where things are and how to add an agent.

The desktop app in `desktop/` also needs [Rust](https://rustup.rs) and the C++ build tools of Visual Studio. The first build takes a few minutes.

```
npm run app          # run it, with the server straight from src/
npm run build:app    # build dist/IDE-Manager-Setup.exe
```

After a change there, run `cargo fmt`, `cargo clippy` and `cargo test` in `desktop/`.

## Conventions

- Code, comments and documentation are in English.
- The app's interface is in Vietnamese and English. Write every new text in both; see [texts and languages](docs/architecture.md#texts-and-languages).
- Do not add runtime `dependencies`. The app must run right after cloning.
- Only read the agents' data. Never write to their folders or read their credential files.
- Session names, prompts and replies are untrusted text: put them on the page with `textContent`, never `innerHTML`.
- Start other programs by their full path, with `findProgram` or `system32` from `src/programs.ts`, and never splice text into a command line.
- A bug fix comes with a test that reproduces the bug.

## Pull requests

1. Fork the repo and create a branch from `main`.
2. Keep each pull request to one change.
3. Run `npm run typecheck` and `npm test`. CI runs both again on Windows.
4. If users will notice the change, add it under "Unreleased" in `CHANGELOG.md`.

## Releasing (maintainers)

1. Set the version with `npm version <new version> --no-git-tag-version`, and turn "Unreleased" in `CHANGELOG.md` into the new version.
2. Commit, then run `npm run build:app` to build from exactly that commit. It asks for the password of the signing key, then writes `dist/IDE-Manager-Setup.exe` and `dist/latest.json`.
3. Try it.
4. Create a GitHub release with the tag `v<new version>`, and attach the installer, `latest.json`, the installer's SHA-256 checksum and the license of the bundled Node.js.

Installed copies find an update through the `latest.json` of the latest release, so a release without it reaches nobody, and neither does a pre-release. The two files belong together: after building again, attach both again.

Do not commit the installer to the repo.

### The signing key

The app only installs updates signed with the key whose public half is `pubkey` in `desktop/tauri.conf.json`. **Whoever loses the private key or its password can never again update the copies that are already installed**, so keep a backup of both. Whoever gets hold of them can sign updates, so never put them in the repo.

- `npx tauri signer generate -w "$HOME\.tauri\ide-manager.key"` makes the pair. Run it in PowerShell: the Command Prompt does not know `$HOME` and would put the key in the repo. Then put the text of `ide-manager.key.pub` in `pubkey`. This is done once.
- The build looks for the key in that place, `.tauri` in your user folder, or where `TAURI_SIGNING_PRIVATE_KEY_PATH` says. Without the key or the password it still builds an installer to try out, but no `latest.json`.
