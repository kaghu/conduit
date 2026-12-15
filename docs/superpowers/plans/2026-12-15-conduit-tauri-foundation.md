# Conduit on Tauri — Plan 1: Foundation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the Electron app on `feat/moving-to-tauri` with a fresh Tauri 2 app
that opens the approved layout, imports the existing Claude accounts, lets the
author add and log in accounts, and has a working plain-shell terminal panel.

**Architecture:** One Tauri 2 process. A Rust backend split into narrow modules
(`config`, `accounts`, `claude`, `terminals`) behind thin Tauri commands, and a
React webview that reaches the backend only through one typed wrapper
(`src/lib/conduit.ts`). Terminal output streams over Tauri `Channel`s.

**Tech Stack:** Tauri 2, Rust (serde, uuid, portable-pty, dirs), React 19,
TypeScript, Vite, Tailwind 4, Zustand, xterm.js 6, shadcn/ui, Vitest +
Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-15-conduit-tauri-design.md`

### Where this plan sits

The spec is split into four plans, built in order. Each leaves a working app.

1. **Foundation** (this plan): repo reset, scaffold, layout, config and
   account import, accounts and login, terminal panel.
2. **Boards:** `secrets` (keychain), tracker adapter trait, Jira, adding a project (its boards are pulled automatically),
   project picker, Issues view with status switcher, issue details in the info
   panel, then Notion with field mapping.
3. **Runs:** `runs` and run-driving in `claude` (worktree per run, streamed
   output, approvals, follow-ups), Running tasks, remembered repo + account.
4. **Planner canvas and MCP list:** carry over the canvas, and add `mcp_view`.

Plans 2–4 are written after this one is built, against the real code.

## Global Constraints

- Never run `git commit`. The author commits. Plan steps leave changes uncommitted.
- Never write to `~/.conduit/conduit.json` or anything in `~/.conduit/plans/`. The
  Electron app is still in use.
- The new app's config is `~/.conduit/conduit-tauri.json`.
- Account Claude config dirs are `~/.conduit/accounts/<uuid>/`, shared with the
  Electron app. Conduit never deletes one.
- An account is authenticated when `<account dir>/.claude.json` has an `oauthAccount`
  field. Email is `oauthAccount.emailAddress`, else `oauthAccount.email`.
- Credentials never reach the webview, config files, Claude runs or terminal shells.
- Plain shell tabs are not tied to an account or to Claude. `CLAUDE_CONFIG_DIR` is
  removed from their environment.
- Windows and macOS. No Linux.
- No installers, auto-update or code signing.
- The webview talks to the backend only through `src/lib/conduit.ts`. No direct
  `@tauri-apps/api` imports elsewhere.
- Tailwind 4 only. Dark-first. No inline `style=` except dynamic values (sizes from
  state, avatar hex colors). Terminal background `#0f0f0f`.
- shadcn primitives live in `src/components/ui/`. No direct `radix-ui` imports
  outside it.
- No `any` without a comment. Add no dependency that this plan doesn't name.
- Visuals are placeholders until the author's Figma design lands.

## Review Focus

1. **`conduit-tauri.json` can't be parsed** (hand-edited, half-written): the app
   shows the error and never overwrites the file. → Task 2.
2. **`conduit.json` is missing, malformed, or has odd entries** (missing fields, an
   id that isn't a UUID, such as `../x`): the import skips bad entries, keeps the
   good ones, and never writes `conduit.json`. → Task 2.
3. **A multi-byte character is split across two PTY reads** (emoji, CJK, box
   drawing in prompts): it shows intact, not as `�`. → Task 4.
4. **Removing an account in Conduit:** the shared account folder stays, so the
   Electron app keeps that login. → Task 3.
5. **`claude` isn't found** (not installed, or a stripped PATH when Conduit is
   started from the Dock or Start menu): Login shows "Claude CLI not found",
   not a dead terminal tab. → Tasks 3 and 8.

---

## File Structure

```
src-tauri/
  Cargo.toml
  tauri.conf.json
  capabilities/default.json
  src/
    main.rs            entry, calls lib::run()
    lib.rs             builder, AppState, command registration
    config.rs          Paths, Config, load_or_init, save, Electron import
    accounts.rs        list/create/remove, auth status
    claude.rs          locate the claude binary
    terminals.rs       PTY sessions, Utf8Chunker, batching
    commands.rs        #[tauri::command] wrappers only
src/
  main.tsx, App.tsx
  lib/conduit.ts       the only backend wrapper
  lib/types.ts         TS mirrors of Rust types
  lib/utils.ts         cn() (from main)
  store/layout.ts      sidebar/terminal sizes, selected menu item
  store/terminals.ts   tabs
  store/accounts.ts    account list
  hooks/useTerminal.ts
  components/ui/*      from main
  components/shell/    AppShell, TopBar, LeftMenu, MainArea, RightSidebar,
                       TerminalPanel, ResizeHandle
  components/terminal/TerminalView.tsx
  components/accounts/AccountsDialog.tsx, AddAccountForm.tsx
  styles/globals.css, styles/tokens/{base,darwin,win32}.css
  test/setup.ts
CLAUDE.md, README.md, .gitignore, package.json, vite.config.ts, tsconfig*.json
```

---

### Task 1: Reset the branch and scaffold Tauri

**Files:**
- Delete: every tracked and untracked file except `.git/` and `docs/superpowers/`
- Create: the Tauri 2 + React + TS scaffold, `CLAUDE.md`, `.gitignore`, `src/test/setup.ts`, `src/App.test.tsx`

**Interfaces:**
- Produces: `npm run tauri dev`, `npm test` (Vitest), `cargo test` in `src-tauri/`

- [ ] **Step 1: Confirm the starting state**

Run: `git branch --show-current && git status --short`
Expected: `feat/moving-to-tauri`, and only `docs/superpowers/` untracked. Stop if not.

- [ ] **Step 2: Delete everything except `.git` and `docs/superpowers`**

Run (Git Bash, repo root): `find . -mindepth 1 -maxdepth 1 ! -name .git ! -name docs -exec rm -rf {} + && find docs -mindepth 1 -maxdepth 1 ! -name superpowers -exec rm -rf {} +`
Expected: `ls -A` shows `.git docs`.

- [ ] **Step 3: Scaffold in the scratchpad and copy in**

Scaffold into an empty scratch folder (the generator won't write into a non-empty
one): `npm create tauri-app@latest conduit -- --template react-ts --manager npm --identifier com.conduit.tauri --yes`.
If a flag is rejected, check `npm create tauri-app@latest -- --help` for its
equivalent. Copy the generated contents into the repo root.

Then set:
- `package.json` `name` to `conduit`
- `tauri.conf.json` `productName` to `Conduit` and the window title to `Conduit`
- default window size 1400×900, min 960×600

The identifier differs from the Electron app's `com.conduit.app` so both apps can
be installed side by side on macOS.

- [ ] **Step 4: Add the frontend dependencies**

Run: `npm i zustand @xterm/xterm @xterm/addon-fit @xterm/addon-webgl radix-ui class-variance-authority clsx tailwind-merge lucide-react && npm i -D tailwindcss @tailwindcss/vite vitest jsdom @testing-library/react @testing-library/user-event @testing-library/jest-dom`
Add `@tailwindcss/vite` to `vite.config.ts` plugins. Add `test: { environment: 'jsdom', setupFiles: ['src/test/setup.ts'] }`, and a `"test": "vitest run"` script.
Set the `@/` → `src/` alias in both `vite.config.ts` and `tsconfig.json`.

- [ ] **Step 5: Add the Rust dependencies**

In `src-tauri/Cargo.toml` `[dependencies]`: `serde = { version = "1", features = ["derive"] }`, `serde_json = "1"`, `uuid = { version = "1", features = ["v4"] }`, `portable-pty = "0.9"`, `dirs = "6"`, `thiserror = "2"`. `[dev-dependencies]`: `tempfile = "3"`. Use the newest compatible versions if these are outdated.

- [ ] **Step 6: Bring over styles and shadcn primitives from `main`**

```bash
mkdir -p src/styles/tokens src/components/ui src/lib
for f in base darwin win32; do git show main:src/renderer/styles/tokens/$f.css > src/styles/tokens/$f.css; done
git show main:src/renderer/styles/globals.css > src/styles/globals.css
for f in button dialog dropdown-menu input label separator; do git show main:src/renderer/components/ui/$f.tsx > src/components/ui/$f.tsx; done
git show main:src/renderer/lib/utils.ts > src/lib/utils.ts
git show main:components.json > components.json
```
In `globals.css`, remove the `linux.css` import, and remove the Electron-only
utilities (`.titlebar-drag` and anything using `-webkit-app-region`). Fix the import
paths in `src/components/ui/*` to `@/lib/utils`. In `components.json`, point the
paths at `src/styles/globals.css`, `@/components`, `@/components/ui`, `@/lib`,
`@/lib/utils` and `@/hooks`. Replace the scaffold's demo `App.tsx` and `App.css`
with an `App` that renders `<div>Conduit</div>`. Import `globals.css` in `main.tsx`.

- [ ] **Step 7: Write a smoke test**

`src/test/setup.ts`: `import '@testing-library/jest-dom/vitest'`.
`src/App.test.tsx`: render `<App />` and assert `screen.getByText('Conduit')` is in the document.

- [ ] **Step 8: Write the new `CLAUDE.md` and `.gitignore`**

`.gitignore`: `node_modules`, `dist`, `src-tauri/target`, `src-tauri/gen/schemas`, `.DS_Store`, `.idea`, `.vscode`, `.claude`.

`CLAUDE.md` describes the Tauri app in the same style as the old one:
- the stack
- the Global Constraints above
- the module table from the spec
- the rule that a new backend call means a Rust command in `commands.rs`, registration in `lib.rs`, and a wrapper in `src/lib/conduit.ts` with its type in `src/lib/types.ts`
- current phase: Plan 1

- [ ] **Step 9: Verify**

Run: `npm test` → 1 passed. Run: `cd src-tauri && cargo test` → `test result: ok`.
Run: `npm run tauri dev` → a window titled "Conduit" shows "Conduit" on a dark background. Close it.

---

### Task 2: `config` — own config file and read-only import

**Files:**
- Create: `src-tauri/src/config.rs`
- Modify: `src-tauri/src/lib.rs` (`mod config;`)
- Test: unit tests in `config.rs` (`#[cfg(test)] mod tests`)

**Interfaces:**
- Produces:
  - `pub struct Paths { pub conduit_dir: PathBuf }` with:
    - `Paths::from_home(home: &Path) -> Paths` (`conduit_dir = home/.conduit`)
    - `config_file()` → `conduit-tauri.json`
    - `electron_config()` → `conduit.json`
    - `accounts_dir()` → `accounts`
    - `account_dir(id: &Uuid)`
  - Every struct below uses `#[serde(rename_all = "camelCase")]`, so the file and the TS types share field names.
  - `pub struct Config { pub version: u32, pub accounts: Vec<Account>, pub ui: UiState }`. `version` is `1`.
  - `pub struct Account { pub id: Uuid, pub alias: String, pub color: String, pub auth_method: AuthMethod, pub created_at: String }`.
  - `#[serde(rename_all = "lowercase")] pub enum AuthMethod { Email, Google }`.
  - `pub struct UiState { pub left_width: u32, pub right_width: u32, pub terminal_height: u32, pub terminal_collapsed: bool }`. Default `220, 320, 240, false`.
  - `pub enum ConfigError { Corrupt { path: PathBuf, reason: String }, Io(std::io::Error) }` (thiserror). `Corrupt` displays as `"<path> could not be read: <reason>. Fix or move the file; Conduit won't overwrite it."`.
  - `pub fn load_or_init(paths: &Paths) -> Result<Config, ConfigError>`
  - `pub fn save(paths: &Paths, cfg: &Config) -> Result<(), ConfigError>` (writes `conduit-tauri.json.tmp`, then renames over the real file)

- [ ] **Step 1: Write the failing tests**

Each test uses `tempfile::tempdir()` as the home folder.
- `first_launch_imports_electron_accounts`: write a `conduit.json` with two accounts in the Electron shape (`alias, color, authMethod, authStatus, workspaceDir, id, createdAt`). After `load_or_init`:
  - `cfg.accounts.len() == 2`, with the same ids, aliases, colors, auth methods and `created_at` values
  - `conduit-tauri.json` exists
  - `conduit.json` bytes are unchanged
- `import_skips_bad_entries`: the accounts array holds one valid account, one missing `alias`, and one with `"id": "../escape"`. Result: only the valid one.
- `missing_electron_config_starts_empty`: no `conduit.json` → `accounts` is empty, `ui == UiState::default()`.
- `malformed_electron_config_starts_empty`: `conduit.json` holds `{not json` → `Ok`, empty accounts, and `conduit.json` is unchanged.
- `existing_config_is_not_reimported`: write `conduit-tauri.json` with zero accounts and a `conduit.json` with one. Result: zero accounts.
- `corrupt_config_is_never_overwritten`: `conduit-tauri.json` holds `{"version":1,"accou`. Result: `Err(ConfigError::Corrupt{..})`, and the file bytes are unchanged.
- `save_then_load_round_trips`: change `ui.terminal_height` to `300`, save, then load → `300`.

- [ ] **Step 2: Run them to see them fail**

Run: `cd src-tauri && cargo test config::` → fails to compile (`load_or_init` not found).

- [ ] **Step 3: Implement `config.rs` to the interface above**

Import by parsing `conduit.json` as `serde_json::Value`, then mapping each entry
that has a parseable UUID `id`, and string `alias`, `color`, `authMethod` and
`createdAt`. Ignore `authStatus` and `workspaceDir`. Never open `conduit.json`
for writing. Create `conduit_dir` if it's missing.

- [ ] **Step 4: Run the tests to see them pass**

Run: `cargo test config::` → 7 passed.

---

### Task 3: `accounts` and `claude` — accounts, auth status, finding the CLI

**Files:**
- Create: `src-tauri/src/accounts.rs`, `src-tauri/src/claude.rs`
- Test: unit tests in each file

**Interfaces:**
- Consumes: `Paths`, `Config`, `Account`, `AuthMethod` (Task 2)
- Produces (`accounts.rs`):
  - `#[serde(rename_all = "camelCase")] pub struct AccountView { #[serde(flatten)] pub account: Account, pub authenticated: bool, pub email: Option<String> }`
  - `pub fn auth_status(paths: &Paths, id: &Uuid) -> (bool, Option<String>)`: reads `account_dir(id)/.claude.json`. A missing or unreadable file gives `(false, None)`.
  - `pub fn list(paths: &Paths, cfg: &Config) -> Vec<AccountView>`: in config order, status read fresh from disk each call.
  - `pub fn create(paths: &Paths, cfg: &mut Config, alias: &str, color: &str, auth_method: AuthMethod) -> Result<Account, AccountError>`: new v4 id, creates the account dir, sets `created_at` (RFC 3339, UTC).
  - `pub fn remove(cfg: &mut Config, id: &Uuid) -> Result<(), AccountError>`: removes from config only.
  - `pub enum AccountError { EmptyAlias, BadColor, NotFound, Io(std::io::Error) }`
- Produces (`claude.rs`):
  - `pub fn candidates(is_windows: bool, home: &Path, env: &dyn Fn(&str) -> Option<String>) -> Vec<PathBuf>`
  - `pub fn locate() -> Option<PathBuf>`: cached in a `OnceLock`.

- [ ] **Step 1: Write the failing tests**

`accounts.rs`:
- `authenticated_when_oauth_account_present`: write `.claude.json` with `{"oauthAccount":{"emailAddress":"a@b.c"}}` → `(true, Some("a@b.c"))`.
- `email_falls_back_to_email_field`: `{"oauthAccount":{"email":"x@y.z"}}` → `(true, Some("x@y.z"))`.
- `pending_when_file_missing_or_garbage`: no file, then a file with `nope` → `(false, None)` both times.
- `create_validates_and_makes_dir`: an alias of `"  "` gives `EmptyAlias`. A color of `"red"` gives `BadColor` (must match `^#[0-9a-fA-F]{6}$`). A valid call creates `account_dir(id)` and appends the account to `cfg.accounts`. The alias is stored trimmed.
- `remove_keeps_account_folder`: create, write a `.claude.json`, then remove. The account is gone from config, and the folder and `.claude.json` still exist. Removing an unknown id gives `NotFound`.

`claude.rs`:
- `windows_candidates_in_order`: home `C:\h`, `APPDATA=C:\h\AppData\Roaming`, `LOCALAPPDATA=C:\h\AppData\Local`. Expected order:
  - `C:\h\.local\bin\claude.exe`
  - `C:\h\.local\bin\claude.cmd`
  - `C:\h\AppData\Roaming\npm\claude.cmd`
  - `C:\h\AppData\Local\npm\claude.cmd`
  - `C:\h\scoop\shims\claude.cmd`
- `unix_candidates_include_common_paths`: home `/h` gives:
  - `/h/.local/bin/claude`
  - `/opt/homebrew/bin/claude`
  - `/usr/local/bin/claude`
  - `/h/.npm-global/bin/claude`
  - `/h/.volta/bin/claude`

- [ ] **Step 2: Run them to see them fail**

Run: `cargo test accounts:: claude::` → compile errors.

- [ ] **Step 3: Implement `accounts.rs` and `claude.rs`**

`locate()` works in this order:
1. On Windows, `where claude`, taking the first line that exists as a file. On macOS, `$SHELL -l -c 'command -v claude'`, taking the output if it's an absolute path that exists.
2. `candidates(...)` (on macOS, also every `~/.nvm/versions/node/*/bin/claude`, newest first).
3. Otherwise `None`.

There's no bare-`claude` fallback, so a missing CLI shows up as `None` (Review Focus 5). Port the logic from `git show main:src/main/terminal-manager.ts` (`resolveClaudePath*`).

- [ ] **Step 4: Run the tests to see them pass**

Run: `cargo test accounts:: claude::` → 7 passed.

---

### Task 4: `terminals` — PTY sessions streamed in batches

**Files:**
- Create: `src-tauri/src/terminals.rs`
- Test: unit tests in `terminals.rs`

**Interfaces:**
- Produces:
  - `#[serde(tag = "kind", rename_all = "camelCase")] pub enum TerminalEvent { Data { data: String }, Exit { code: Option<u32> } }`
  - `pub struct Utf8Chunker` with `new()` and `push(&mut self, bytes: &[u8]) -> String`. It keeps an incomplete trailing UTF-8 sequence for the next push, and turns invalid bytes into `U+FFFD`.
  - `pub enum Launch { Shell, Login { claude: PathBuf, config_dir: PathBuf } }`
  - `pub fn build_command(launch: &Launch, is_windows: bool, env: &[(String, String)]) -> portable_pty::CommandBuilder`
  - `pub struct TerminalManager` with `Default`, and these methods:
    - `open(&self, launch: Launch, cols: u16, rows: u16, on_event: Box<dyn Fn(TerminalEvent) + Send + Sync>) -> Result<String, TerminalError>` → id (uuid)
    - `write(&self, id: &str, data: &str)`
    - `resize(&self, id: &str, cols: u16, rows: u16)`
    - `close(&self, id: &str)`
    - `close_all(&self)`
    - `is_open(&self, id: &str) -> bool`
    - `write`, `resize` and `close` return `Result<(), TerminalError>`
  - `pub enum TerminalError { NotFound, Spawn(String) }`

- [ ] **Step 1: Write the failing tests**

- `chunker_joins_split_multibyte`: push the first 2 bytes of `"é😀"` (`é` is 2 bytes) → `"é"`. Push the next 2 bytes → `""`. Push the last 2 → `"😀"`.
- `chunker_replaces_invalid`: push `[0x66, 0xFF, 0x67]` → `"f\u{FFFD}g"`.
- `shell_env_drops_claude_config_dir`: `build_command(&Launch::Shell, cfg!(windows), &[("CLAUDE_CONFIG_DIR".into(), "x".into()), ("FOO".into(), "1".into())])` gives `get_env("CLAUDE_CONFIG_DIR") == None` and `get_env("FOO") == Some("1")`.
- `login_sets_config_dir`: `Launch::Login { claude: "/bin/claude".into(), config_dir: "/c".into() }` gives `get_env("CLAUDE_CONFIG_DIR") == Some("/c")`.
- `windows_cmd_shim_runs_through_cmd`: `Launch::Login` with `claude = C:\x\claude.cmd` and `is_windows = true` → the program is `cmd.exe` and the args are `["/d", "/c", "C:\\x\\claude.cmd"]`.
- `shell_echo_round_trip` (spawns a real shell): open `Launch::Shell`, write `echo conduit-ok\r`, and collect `Data` events for up to 5 s. Assert the joined output contains `conduit-ok`. `close(id)` then gives `is_open == false`.
- `unknown_id_is_not_found`: `write("nope", "x")` → `Err(TerminalError::NotFound)`.

- [ ] **Step 2: Run them to see them fail**

Run: `cargo test terminals::` → compile errors.

- [ ] **Step 3: Implement `terminals.rs`**

- **Shell:** on Windows `powershell.exe -NoLogo`; on macOS `$SHELL` (else `/bin/zsh`) with `-l`. It starts in the home folder. The environment is the process env minus `CLAUDE_CONFIG_DIR`, plus `TERM=xterm-256color`.
- **Login:** runs `claude` directly, or through `cmd.exe /d /c` for `.cmd`/`.bat`. On macOS, through `$SHELL -l -c 'exec "<path>"'`. Sets `CLAUDE_CONFIG_DIR=<config_dir>`.
- **Reading:** one reader thread per session feeds a `Utf8Chunker`. A flusher sends `Data` when 64 KB are buffered, or 16 ms after the first unsent byte, whichever comes first. On EOF it flushes, then sends `Exit` with the child's exit code and removes the session.
- **Closing:** `close` kills the child. Sending after close is ignored, never a panic.

- [ ] **Step 4: Run the tests to see them pass**

Run: `cargo test terminals::` → 7 passed.

---

### Task 5: Commands and the typed frontend wrapper

**Files:**
- Create: `src-tauri/src/commands.rs`, `src/lib/types.ts`, `src/lib/conduit.ts`
- Modify: `src-tauri/src/lib.rs`, `src-tauri/capabilities/default.json`
- Test: `src/lib/conduit.test.ts`

**Interfaces:**
- Consumes: Tasks 2–4.
- Produces (Rust): `pub struct AppState { pub paths: Paths, pub config: Mutex<Config>, pub terminals: TerminalManager }`. It's built in `setup` from `dirs::home_dir()`. If `load_or_init` fails, the app still opens, and every command returns the `ConfigError` text. `close_all` runs on window close.

Commands. All return `Result<T, String>`. Argument names are camelCase on the JS side.

| Command | Args | Returns |
|---|---|---|
| `app_platform` | — | `"win32" \| "darwin"` |
| `ui_get` | — | `UiState` |
| `ui_set` | `ui: UiState` | `()`, saves config |
| `accounts_list` | — | `AccountView[]` |
| `accounts_create` | `alias, color, authMethod` | `AccountView`, saves config |
| `accounts_remove` | `id` | `()`, saves config |
| `accounts_login` | `id, cols, rows, onEvent: Channel<TerminalEvent>` | terminal id. Errors with `"Claude CLI not found"` when `locate()` is `None`. Starts a thread that checks `auth_status` every second while the terminal is open. On the first `true`, it emits the app event `account-authenticated` with the `AccountView`, then stops. |
| `terminal_open` | `cols, rows, onEvent: Channel<TerminalEvent>` | terminal id |
| `terminal_write` | `id, data` | `()` |
| `terminal_resize` | `id, cols, rows` | `()` |
| `terminal_close` | `id` | `()` |

- Produces (TS, `src/lib/types.ts`): `Platform`, `AuthMethod`, `UiState`, `AccountView`, `TerminalEvent`. These mirror the Rust serde output exactly (camelCase; `TerminalEvent` is `{kind:'data',data}|{kind:'exit',code:number|null}`).
- Produces (TS, `src/lib/conduit.ts`):
  ```ts
  export const conduit: {
    app: { platform(): Promise<Platform> }
    ui: { get(): Promise<UiState>; set(ui: UiState): Promise<void> }
    accounts: {
      list(): Promise<AccountView[]>
      create(alias: string, color: string, authMethod: AuthMethod): Promise<AccountView>
      remove(id: string): Promise<void>
      login(id: string, cols: number, rows: number, onEvent: (e: TerminalEvent) => void): Promise<string>
      onAuthenticated(cb: (a: AccountView) => void): Promise<() => void>
    }
    terminal: {
      open(cols: number, rows: number, onEvent: (e: TerminalEvent) => void): Promise<string>
      write(id: string, data: string): Promise<void>
      resize(id: string, cols: number, rows: number): Promise<void>
      close(id: string): Promise<void>
    }
  }
  ```

- [ ] **Step 1: Write the failing tests**

`src/lib/conduit.test.ts` uses `mockIPC` and `clearMocks` from `@tauri-apps/api/mocks`:
- `accounts.create` calls `accounts_create` with `{ alias: 'Work', color: '#112233', authMethod: 'email' }` and returns the mocked `AccountView`.
- `ui.set` passes `{ ui }` unchanged.
- `terminal.write` calls `terminal_write` with `{ id: 't1', data: 'ls\r' }`.
- A command that rejects with `"Claude CLI not found"` makes `accounts.login` reject with an `Error` whose message is that text.

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run src/lib/conduit.test.ts` → fails (module not found).

- [ ] **Step 3: Implement `commands.rs`, register the commands in `lib.rs`, and write `conduit.ts` and `types.ts`**

`conduit.ts` wraps each `invoke` call and rethrows string errors as `Error`. Channels
are created with `new Channel<TerminalEvent>()`, with `onmessage` set to the
callback. Grant the core event permissions the `listen` call needs in
`capabilities/default.json`.

- [ ] **Step 4: Verify**

Run: `npx vitest run src/lib/conduit.test.ts` → 4 passed. Run: `cd src-tauri && cargo build` → no errors or warnings about unused commands.

---

### Task 6: Layout shell

**Files:**
- Create: `src/store/layout.ts`, `src/components/shell/{AppShell,TopBar,LeftMenu,MainArea,RightSidebar,TerminalPanel,ResizeHandle}.tsx`
- Modify: `src/App.tsx`, `src/main.tsx`
- Test: `src/store/layout.test.ts`, `src/components/shell/AppShell.test.tsx`

**Interfaces:**
- Consumes: `conduit.app.platform`, `conduit.ui.get`, `conduit.ui.set`
- Produces: `useLayout` (Zustand) with:
  - state: `ui: UiState`, `menuItem: 'issues' | 'planner'` (default `'issues'`)
  - `hydrate(ui: UiState)`
  - `setLeftWidth(px)` (clamped 180–360)
  - `setRightWidth(px)` (clamped 260–560)
  - `setTerminalHeight(px)` (clamped 120 to 70% of `window.innerHeight`)
  - `toggleTerminal()`
  - `selectMenu(item)`

  Changes to `ui` are saved through `conduit.ui.set`, debounced 300 ms.

Layout, as in the spec sketch:
- Top bar across the full width:
  - top left: a project picker button showing "No projects"
  - search: an input, disabled for now
  - an Accounts button
  - a **Connect board** button, disabled with the tooltip "Coming in Boards"
- Left sidebar: the menu, with Issues selected and Planner.
- Main area: shows the selected item. Each has a placeholder empty state:
  - Issues: "Connect a board to see issues"
  - Planner: "Planner canvas comes later"
- Right sidebar: a "Running tasks" header and the empty state "No runs yet".
- Terminal panel: under the main area only, between the two sidebars. It has a drag handle on top and a collapse toggle.

At boot, `main.tsx` awaits `conduit.app.platform()`, then sets `data-platform` on
`<html>`, then hydrates `useLayout` from `conduit.ui.get()`. If `ui.get` fails
(a corrupt config), it shows a full-window error with the message text.

- [ ] **Step 1: Write the failing tests**

- `layout.test.ts`:
  - `setLeftWidth(50)` gives `ui.leftWidth === 180`, and `setLeftWidth(999)` gives `360`.
  - `toggleTerminal()` flips `terminalCollapsed`.
  - After a change, `conduit.ui.set` (mocked with `vi.mock('@/lib/conduit')`) is called once, 300 ms later (fake timers), with the new `ui`.
- `AppShell.test.tsx`:
  - Renders `Issues` with `aria-current="page"`.
  - Renders the text "Connect a board to see issues", "Running tasks" and a disabled "Connect board" button.
  - Clicking `Planner` shows "Planner canvas comes later".
  - Clicking the terminal collapse toggle hides the terminal region (`role="region"`, name "Terminal").

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run src/store src/components/shell` → fails.

- [ ] **Step 3: Implement**

Use a CSS grid for the frame. Sizes come from the store as inline `style` values
(dynamic values are allowed). `ResizeHandle` uses pointer capture and calls the
store's setters. The terminal panel body is `TerminalPanel` (filled in Task 7);
for now it renders an empty tab bar.

- [ ] **Step 4: Verify**

Run: `npx vitest run src/store src/components/shell` → all pass. Run: `npm run tauri dev` → the layout matches the spec sketch. Drag all three handles, collapse the terminal, quit and relaunch → the sizes and collapsed state are restored.

---

### Task 7: Terminal panel with plain shell tabs

**Files:**
- Create: `src/store/terminals.ts`, `src/hooks/useTerminal.ts`, `src/components/terminal/TerminalView.tsx`
- Modify: `src/components/shell/TerminalPanel.tsx`
- Test: `src/store/terminals.test.ts`

**Interfaces:**
- Consumes: `conduit.terminal.*`
- Produces: `useTerminals` (Zustand) with:
  - `tabs: { id: string; title: string; kind: 'shell' | 'login'; exited: boolean }[]`
  - `activeId: string | null`
  - `add(tab)`: makes it active
  - `close(id)`: calls `conduit.terminal.close`. Activates the tab to the right, else the one to the left, else `null`.
  - `setActive(id)`
  - `markExited(id)`

  Shell tabs are titled `Shell 1`, `Shell 2` and so on, counting up and never reused within a session.
- Produces: `useTerminal(opts: { open: (cols: number, rows: number, onEvent: (e: TerminalEvent) => void) => Promise<string>; visible: boolean; onReady: (id: string) => void; onExit: () => void })`, which returns a container ref. It creates the xterm (theme and WebGL fallback as in `git show main:src/renderer/hooks/useTerminal.ts`), fits it, calls `open` with the fitted size, writes `data` events, prints `[Process exited]` on `exit`, and sends resizes and keystrokes through `conduit.terminal`. On unmount, it disposes the xterm and closes the terminal.

- [ ] **Step 1: Write the failing tests**

`terminals.test.ts` (with `conduit` mocked):
- Two `add` calls give titles `Shell 1` and `Shell 2`, with the second active.
- `close` of the active middle tab activates the right neighbor, and calls `conduit.terminal.close` with its id.
- Closing the last tab gives `activeId === null`.
- Closing `Shell 2` and adding again gives `Shell 3`.

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run src/store/terminals.test.ts` → fails.

- [ ] **Step 3: Implement**

The tab bar has a `+` that opens a shell tab, and a close button on each tab.
Every tab stays mounted, and inactive ones are hidden, so their scrollback
survives switching. When the panel is first shown with no tabs, it opens
`Shell 1`.

- [ ] **Step 4: Verify**

Run: `npx vitest run src/store/terminals.test.ts` → 4 passed.
`npm run tauri dev`, then check:
- Windows gives a PowerShell prompt in the home folder.
- `echo é😀─┼` prints intact.
- `$env:CLAUDE_CONFIG_DIR` is empty, even if Conduit was started from a shell that set it.
- `exit` shows `[Process exited]`.
- Three tabs keep their own scrollback when you switch between them.
- Resizing the panel reflows a long `ls`/`dir` listing.

---

### Task 8: Accounts dialog and login

**Files:**
- Create: `src/store/accounts.ts`, `src/components/accounts/AccountsDialog.tsx`, `src/components/accounts/AddAccountForm.tsx`
- Modify: `src/components/shell/TopBar.tsx` (the Accounts button opens the dialog)
- Test: `src/components/accounts/AccountsDialog.test.tsx`

**Interfaces:**
- Consumes: `conduit.accounts.*`, `useTerminals.add`, `useTerminal`'s `open` option
- Produces: `useAccounts` (Zustand) with:
  - `accounts: AccountView[]`
  - `load()`
  - `create(alias, color, authMethod)`
  - `remove(id)`
  - `upsert(a: AccountView)`

  `load()` runs at boot. `conduit.accounts.onAuthenticated(upsert)` is subscribed at boot.

The dialog lists each account with its color dot, alias, email (when
authenticated) and status: "Logged in" or "Not logged in". Each row has:
- **Log in**, only when not logged in. It opens a terminal tab titled `Login: <alias>` of kind `login`, whose `open` is `conduit.accounts.login(id, …)`, and shows the terminal panel if it's collapsed.
- **Remove**, after a confirm that says "Removes <alias> from Conduit. Its Claude login folder is kept, so the Electron app still has it."

The add form has:
- an alias
- a color, as six preset swatches
- an auth method: Email or Google, which is stored only, as in the Electron app

On submit it calls `create`, then starts the login for the new account. If login
rejects, for example with `Claude CLI not found`, the error shows in the dialog
and no tab is left open.

- [ ] **Step 1: Write the failing tests**

`AccountsDialog.test.tsx` (with `conduit` and `useTerminals` mocked):
- Two accounts, one authenticated as `a@b.c`, render as "Logged in · a@b.c" and "Not logged in". Only the second has a Log in button.
- Submitting the form with alias `Work` calls `conduit.accounts.create('Work', <preset hex>, 'email')`.
- Submitting with an empty alias shows "Alias is required" and doesn't call `create`.
- With `conduit.accounts.login` rejecting `new Error('Claude CLI not found')`, clicking Log in shows "Claude CLI not found", and `useTerminals.getState().tabs` has no `login` tab.
- Confirming Remove calls `conduit.accounts.remove(id)`, and the row disappears.

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run src/components/accounts` → fails.

- [ ] **Step 3: Implement**

When `onAuthenticated` fires, the login tab's title gets ` ✓` appended, and the tab
is left open so you can see the CLI's final output.

- [ ] **Step 4: Verify**

Run: `npx vitest run src/components/accounts` → 5 passed.

---

### Task 9: End-to-end check on the real machine

**Files:** none (only fix whatever this check finds, in the task that owns it)

- [ ] **Step 1: Record the Electron app's state**

Run: `sha256sum ~/.conduit/conduit.json; ls ~/.conduit/accounts ~/.conduit/plans | sha256sum`. Save the output.

- [ ] **Step 2: Run the full suites**

Run: `npm test` → all pass. Run: `cd src-tauri && cargo test && cargo clippy -- -D warnings` → ok, no warnings.

- [ ] **Step 3: Walk through it on Windows** (`npm run tauri dev`)

- The Accounts dialog lists the Electron app's accounts. The ones logged in there show "Logged in" with their email, without logging in again.
- Add an account, log in through the terminal tab. The row flips to "Logged in" with no reload.
- Remove that account. The folder `~/.conduit/accounts/<its id>/` still exists.
- Shell tabs pass the Task 7 checks.
- Quit and relaunch. The accounts and layout sizes persist.

- [ ] **Step 4: Confirm the Electron app was untouched**

Re-run Step 1's commands. The `conduit.json` hash is identical. The listing hash
differs only by the folder of the account added in Step 3. Open the Electron app:
its accounts and plans are as before.

- [ ] **Step 5: Check idle memory**

With one shell tab open and idle, note Conduit's total memory: the app process plus
its WebView2 children in Task Manager. Report the number. It's a baseline for
later plans, not a pass/fail gate.

- [ ] **Step 6: macOS**

On a Mac, repeat Steps 2–4. Also check that Login works when Conduit is opened
from Finder (`npm run tauri build`, then open the `.app`), not only from a
terminal. This covers a stripped PATH.
