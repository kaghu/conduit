# Conduit: Electron to Tauri 2 migration

Status: inventory and plan done. The port itself has not started: Rust (`rustc`, `cargo`, `rustup`) is not installed on the dev machine, so `src-tauri/` cannot be scaffolded or built yet.

## 1. Inventory of the current app

| Area | Current implementation |
|---|---|
| Shell | Electron 42, `electron-vite` 5 (main / preload / renderer builds), `electron-builder` 26 for packaging (dmg/zip, nsis, AppImage/deb) |
| Frontend | React 19, TypeScript 6, Tailwind 4 (`@tailwindcss/vite`), Zustand 5, shadcn/ui (`radix-ui`), `@xyflow/react`, xterm.js 6 (+ fit, webgl addons). Entry: `src/renderer/index.html`; alias `@` → `src/renderer` |
| Bridge | `src/preload/index.ts` exposes `window.conduit` (`ConduitAPI` in `src/shared/types.ts`) via `contextBridge` |
| Main entry | `src/main/index.ts`: one `BrowserWindow` 1200×800 (min 800×500), `titleBarStyle: 'hiddenInset'`, bg `#0f0f0f`, dev Dock icon, DevTools in dev, closes PTYs on `window-all-closed` / `before-quit` |
| Native menu | `src/main/menu.ts`: app/File/Edit/View/Window role menus + dynamic "Accounts" menu (radio items, `CmdOrCtrl+1..9`, Add Account…, Sign out) rebuilt on `menu:sync` |
| Terminals | `src/main/terminal-manager.ts`: **node-pty** (native module), spawns `claude` inside a login shell (`$SHELL -l -c "claude; exec $SHELL -l"`) or `powershell.exe` on Windows, env `CLAUDE_CONFIG_DIR=~/.conduit/accounts/<id>`, output batched (16 ms / 64 KB), resolves `claude` path via login-shell `which` / `where` + well-known locations, debug log to `~/.conduit/terminal-manager.log` |
| Headless agents | `src/main/claude-headless.ts`: `child_process.spawn(claude -p --output-format stream-json --verbose …)`, prompt on stdin, parses JSON lines into `StreamEvent`s, cancel = `SIGTERM` |
| Planner | `src/main/planner-agent.ts`: chat turns via headless claude in `plan` permission mode, extracts ```` ```conduit-plan ```` JSON block into phases/tickets |
| Run manager | `src/main/run-manager.ts`: executes a plan's queued items sequentially (`acceptEdits`), resumes session ids, writes per-item JSONL logs |
| Persistence | Plain JSON files under `~/.conduit/`: `conduit.json` (accounts), `accounts/<uuid>/` (Claude config dir, `.claude.json` written by CLI), `workspaces/<uuid>/`, `plans/<id>.json` (atomic write + per-plan write queue), `runs/<runId>/<itemId>.jsonl`. Renderer uses `localStorage` for panel widths only |
| Auth | `account:start-auth` spawns an auth PTY, then polls every 1 s **and** `fs.watch`es the config dir for `.claude.json` with `oauthAccount`, emits `account:authenticated` |
| Dialogs | `dialog.showOpenDialog` (directory, createDirectory) |
| Not used | tray, notifications, auto-update, clipboard API, global shortcuts, keytar (listed as external in vite config but not imported), deep links |
| Native modules | `node-pty` only (+ `scripts/patch-node-pty.js` Windows Spectre patch, postinstall) |
| Icons | `resources/icon.icon` (Icon Composer / Liquid Glass, macOS), `icon.png`, `icon-foreground.png`, `icon-transparent.png`, `app_icon.png` |
| Window chrome CSS | `.titlebar-drag` uses `-webkit-app-region: drag` (Electron-only); `titlebar-macos-padding` leaves room for traffic lights |
| Tests | `src/shared/plan.test.ts` (vitest, not in `package.json` scripts or devDependencies); no lint script |

### Known lifecycle bugs to fix during the port

- Headless `claude -p` processes (planner + run items) are **not** killed on quit/window close; only PTYs are. Agents keep running after quit.
- On macOS the app outlives the window; `mainWindow.webContents.send` from a still-running planner/run/PTY then targets a destroyed window and throws.
- `cancel()` sends `SIGTERM` to `claude` only; children it spawned (tools, shells) can survive. The port should kill the whole process group.

## 2. Target architecture (Tauri 2)

- `src-tauri/` Rust crate, `tauri` 2.x. Frontend unchanged: Vite builds `src/renderer` to `out/renderer`; `tauri.conf.json` → `build.devUrl: http://localhost:5173`, `build.frontendDist: ../out/renderer`, `beforeDevCommand: npm run dev:web`, `beforeBuildCommand: npm run build:web`.
- Plain `vite.config.ts` replaces `electron.vite.config.ts` (same `@` alias, tailwind plugin, root `src/renderer`).
- `src/renderer/lib/conduit.ts` (new): implements the existing `ConduitAPI` over `invoke` / `listen` from `@tauri-apps/api` and assigns `window.conduit`, so components stay untouched. `src/preload/` is deleted.
- Rust modules mirroring today's main process:

| Rust module | Replaces | Crates |
|---|---|---|
| `paths.rs` | `~/.conduit` layout, id validation | `dirs` |
| `accounts.rs` | `account-manager.ts` | `serde_json`, `uuid` |
| `claude_path.rs` | `resolveClaudePath`, `buildClaudeEnv`, `resolveWorkdir` | std |
| `terminals.rs` | `terminal-manager.ts` | **`portable-pty`**, reader thread per PTY with 16 ms / 64 KB batching |
| `headless.rs` | `claude-headless.ts` + `toStreamEvents` | `tokio::process` (`process_group(0)`, kill group on cancel), `serde_json` |
| `plans.rs` | `plan-store.ts` (atomic write, per-plan `tokio::sync::Mutex` queue, JSONL logs) | `tokio::fs` |
| `planner.rs` | `planner-agent.ts` (prompts, `extractPhases`, keep-started-tickets) | `regex` |
| `runs.rs` | `run-manager.ts` | tokio tasks + cancellation |
| `menu.rs` | `menu.ts` | `tauri::menu` (`PredefinedMenuItem` for roles, `CheckMenuItem` for accounts) |
| `lib.rs` | `index.ts` + `ipc.ts` | builder, plugins, `RunEvent::ExitRequested` / `WindowEvent::Destroyed` → kill all PTYs + headless children |

Logic currently in `src/shared/ticket-status.ts` (`keepStartedTickets`, `startedTickets`) is needed by the planner backend; it gets ported to Rust and the TS copy stays for the UI.

### Plugins

| Need | Plugin |
|---|---|
| Directory picker | `tauri-plugin-dialog` |
| Auth-file watch | `notify` crate (plus 1 s poll fallback, as today) |
| Opening links, if added later | `tauri-plugin-opener` |
| Packaging/updates | built-in bundler; no updater (none today) |
| Persistence | keep the existing JSON files (compatible with current user data); no `tauri-plugin-store` needed |

### Window

`tauri.conf.json` window: 1200×800, min 800×500, `titleBarStyle: "Overlay"`, `hiddenTitle: true`, `backgroundColor: "#0f0f0f"`. Replace `-webkit-app-region: drag` with `data-tauri-drag-region` on the three drag elements (`TopBar`, `AccountHeader`, `Sidebar` strip, `WelcomePage`), and grant `core:window:allow-start-dragging`.

### Capabilities (`src-tauri/capabilities/default.json`)

`core:default`, `core:event:default`, `core:window:allow-start-dragging`, `dialog:allow-open`, plus the app's own commands (auto-allowed for the main window via `build.rs` `AppManifest` or listed explicitly).

## 3. IPC mapping

Requests (`ipcRenderer.invoke` / `send`) become `#[tauri::command]`s; Rust→UI pushes become `app.emit(...)` events. Command names use snake_case; the adapter keeps the `ConduitAPI` shape.

| Electron channel | Kind | Tauri | Notes |
|---|---|---|---|
| `app:get-platform` | invoke | command `app_get_platform` | or `@tauri-apps/plugin-os` `platform()`; command avoids a plugin |
| `menu:sync` | send | command `menu_sync(state)` | rebuilds menu via `app.set_menu` |
| `menu:action` | main→UI | event `menu:action` | from `on_menu_event`, ids `account:<id>`, `add-account`, `sign-out` |
| `account:list` | invoke | `account_list` | |
| `account:create` | invoke | `account_create(data)` | |
| `account:update` | invoke | `account_update(id, data)` | |
| `account:delete` | invoke | `account_delete(id)` | also cancels planner, stops runs, deletes plans |
| `account:start-auth` | invoke | `account_start_auth(accountId)` → terminal id | spawns auth PTY + `notify` watcher + poll |
| `account:logout` | invoke | `account_logout(id)` | |
| `account:email` | invoke | `account_email(id)` | |
| `account:authenticated` | main→UI | event `account:authenticated` | |
| `dialog:pick-directory` | invoke | `tauri-plugin-dialog` `open({directory:true, defaultPath})` called from the adapter | no Rust command needed |
| `terminal:create` | invoke | `terminal_create(accountId, cwd?, resumeSessionId?)` | |
| `terminal:write` | send | `terminal_write(id, data)` | fire-and-forget `invoke` |
| `terminal:resize` | send | `terminal_resize(id, cols, rows)` | |
| `terminal:close` | send | `terminal_close(id)` | |
| `terminal:data` | main→UI | event `terminal:data` `{terminalId, data}` | consider `tauri::ipc::Channel` per terminal later for throughput |
| `terminal:exit` | main→UI | event `terminal:exit` `{terminalId, code}` | |
| `plan:list` / `get` / `create` / `save` / `delete` | invoke | `plan_list`, `plan_get`, `plan_create`, `plan_save`, `plan_delete` | |
| `planner:send` | invoke | `planner_send(planId, text, generate)` | async command |
| `planner:cancel` | send | `planner_cancel(planId)` | |
| `planner:event` | main→UI | event `planner:event` | |
| `run:start` | invoke | `run_start(planId)` | spawns tokio task, returns at once |
| `run:stop` | send | `run_stop(planId)` | |
| `run:log` | invoke | `run_log(planId, itemId)` | |
| `run:event` | main→UI | event `run:event` | |

Event payloads that were multiple positional args (`terminal:data`, `terminal:exit`) become objects; the adapter unpacks them, so `ConduitAPI` is unchanged.

## 4. Steps

1. **Toolchain** (blocked): install Rust via rustup (`curl https://sh.rustup.rs -sSf | sh`), then `npm i -D @tauri-apps/cli@^2`. Xcode is present.
2. Scaffold `src-tauri/` (Cargo.toml, `tauri.conf.json`, `build.rs`, capabilities, icons generated with `npx tauri icon resources/icon.png`; macOS bundle keeps `resources/icon.icon` if the bundler supports it, else the generated `.icns`).
3. Add `vite.config.ts`, `npm run dev:web` / `build:web`; replace preload with `src/renderer/lib/conduit.ts` adapter; switch drag regions.
4. Port backend modules in the order: paths/accounts → claude path → terminals (portable-pty) → auth watcher → plans → headless → planner → runs → menu → lifecycle cleanup.
5. Remove Electron: `electron`, `electron-vite`, `electron-builder`, `node-pty`, `uuid` (if no longer used in renderer), `electron-builder.yml(.bak)`, `electron.vite.config.ts`, `scripts/patch-node-pty.js`, `src/main`, `src/preload`, `tsconfig.node.json` entries. Scripts: `dev` → `tauri dev`, `build` → `tauri build`. Update README and CLAUDE.md (process boundary rules now refer to Tauri commands).
6. Verify: `tsc --noEmit -p tsconfig.web.json`, vitest for `plan.test.ts`, `cargo check`, `cargo clippy -- -D warnings`, `cargo tauri build --debug`, manual smoke: add account/auth, terminal I/O + resize, planner chat, run + stop, quit mid-run (no orphan `claude` processes).

## 5. Behaviour differences to expect

- WebView instead of Chromium: macOS uses WKWebView (Safari engine). xterm.js WebGL addon works in WKWebView but should fall back to the DOM renderer if context creation fails. Windows uses WebView2, Linux WebKitGTK.
- DevTools: open via right-click → Inspect in debug builds (or `window.open_devtools()`), not automatically.
- `localStorage` origin changes (`tauri://localhost`), so saved panel widths reset once. All `~/.conduit` data is reused as-is.
- The macOS Liquid Glass `icon.icon` needs checking with the Tauri bundler; fallback is a standard `.icns`.

## Status / next steps (paused 2026-12-15)

- Done: inventory and plan (this file). No other repo changes; nothing committed.
- Rust install: started with the official rustup installer, but the download of `rustup-init` from static.rust-lang.org stalled for 15+ minutes. I stopped it before anything was installed (`~/.cargo` and `~/.rustup` don't exist), so there is nothing half-installed.
- Resume here: re-run `curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --no-modify-path`, then `source ~/.cargo/env`, then section 4 from step 2 (scaffold `src-tauri/`).
- Open question for the owner: commit per step, or leave all commits to them (the default).
