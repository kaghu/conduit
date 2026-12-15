# Conduit

Multi-account Claude control center. Tauri 2 + Rust backend + React 19 + TypeScript + Vite + Tailwind 4 + Zustand + xterm.js 6 + shadcn/ui. Tests: Vitest + Testing Library (frontend), `cargo test` (backend).

Spec: `docs/superpowers/specs/2026-12-15-conduit-tauri-design.md`.

## Critical rules

**Process boundary** — the webview reaches the backend only through `src/lib/conduit.ts`. No direct `@tauri-apps/api` imports anywhere else.

**New backend call** → a Rust command in `src-tauri/src/commands.rs`, registered in `src-tauri/src/lib.rs`, and a wrapper in `src/lib/conduit.ts` with its types in `src/lib/types.ts`. Commands are thin: logic lives in the modules below.

**State** → shared UI state in Zustand stores under `src/store/`.

**Never commit.** The author commits.

**The Electron app is still in use.** Never write to `~/.conduit/conduit.json` or anything in `~/.conduit/plans/`. This app's config is `~/.conduit/conduit-tauri.json`.

**Accounts** → each account's Claude config dir is `~/.conduit/accounts/<uuid>/`, shared with the Electron app. Conduit never deletes one. An account is authenticated when `<account dir>/.claude.json` has an `oauthAccount` field; email is `oauthAccount.emailAddress`, else `oauthAccount.email`.

**Credentials** never reach the webview, config files, Claude runs or terminal shells.

**Terminals** → plain shell tabs are not tied to an account or to Claude; `CLAUDE_CONFIG_DIR` is removed from their environment.

## Backend modules (`src-tauri/src/`)

| Module | Responsibility |
|---|---|
| `config` | Own config file `~/.conduit/conduit-tauri.json`: accounts, boards, projects, run defaults, UI state. First launch imports accounts read-only from `~/.conduit/conduit.json`. |
| `accounts` | Account CRUD; per-account `CLAUDE_CONFIG_DIR`; auth status from `.claude.json` `oauthAccount`; login by spawning `claude` in a PTY. |
| `terminals` | PTYs via `portable-pty` for shell tabs and account login; output streamed over Tauri `Channel`s; write/resize/close. |
| `claude` | Locate the `claude` binary on Windows and macOS; later, drive runs. |
| `runs` | (Plan 3) Worktree per run, run state, logs, events. |
| `trackers` | (Plan 2) Adapter trait + Jira, then Notion, over REST. |
| `secrets` | (Plan 2) Tracker tokens in the OS keychain only. |
| `mcp_view` | (Plan 4) Read-only list of each account's MCP servers. |
| `commands` | `#[tauri::command]` wrappers only. |

## Do not

- Support Linux, or add installers, auto-update or code signing
- Add a dependency without a reason the current plan names
- Use `any` without a comment

## Styling

Tailwind 4 only. Dark-first. No inline `style=` except dynamic values (sizes from state, avatar hex colors). Terminal background `#0f0f0f`.

**Design tokens** — `src/styles/tokens/`: `base.css` + `darwin.css` / `win32.css`. Platform set at boot via `conduit.app.platform()` → `data-platform` on `<html>`. Map shadcn CSS variables onto these tokens; do not invent a second palette.

**Interactive UI** — shadcn/ui under `src/components/ui/`. No direct `radix-ui` imports outside it.

Visuals are placeholders until the author's Figma design lands.

## Current phase

Plan 1 (Foundation): `docs/superpowers/plans/2026-12-15-conduit-tauri-foundation.md` — scaffold, layout, config and account import, accounts and login, terminal panel. Plans 2 (Boards), 3 (Runs) and 4 (Planner canvas, MCP list) come after.
