# Shell Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Restyle Conduit's shell in the tauri-ui look: dark, inset shadcn sidebar (max 240px) with an icon column + account menu at the bottom, content card, terminal hidden until opened, macOS overlay title bar, desktop defaults.

**Architecture:** Restyle in place. Persisted UI state gains `currentAccountId`; the layout store gains the 240px clamp and "terminal closed at launch". The left menu becomes a shadcn `Sidebar`; a new `UserMenu` and `SettingsDialog` replace the top-bar Accounts button and `AccountsDialog` entry point. Window chrome changes live in `tauri.conf.json` + capabilities, reached from the webview only through `conduit.ts`.

**Tech Stack:** Tauri 2, Rust, React 19, TS, Tailwind 4, Zustand, shadcn/ui (new-york, `radix-ui` package), lucide-react, Vitest + Testing Library, `cargo test`.

**Spec:** `docs/superpowers/specs/2026-12-15-shell-redesign-design.md`

## Global Constraints

- **Never commit.** Each task ends with "stop for the author"; the author commits.
- Webview reaches the backend only via `src/lib/conduit.ts`; no `@tauri-apps/api` imports elsewhere.
- Tailwind only; no inline `style=` except dynamic values (widths/heights from state, account hex colors).
- One palette: values in `src/styles/tokens/darwin.css` / `win32.css` (+ `base.css` mapping). shadcn variables (`--background`, `--sidebar*`, …) map onto `--ds-*` tokens.
- shadcn components live in `src/components/ui/`; no `radix-ui` imports outside it.
- New deps: only what `npx shadcn@latest add sidebar tooltip avatar` pulls in. `lucide-react` is already installed.
- Terminal background `#0f0f0f`.
- Never write `~/.conduit/conduit.json` or `~/.conduit/plans/`.
- Left sidebar width clamp **180–240px, default 240**. Bottom icons **32×32**, at most **2**.
- Run all frontend tests with `npx vitest run`; backend with `cargo test` in `src-tauri/` (`~/.cargo/bin` on PATH; node from `~/.nvm/versions/node/v24.16.0/bin`).

## Review Focus

1. **Existing `conduit-tauri.json` without `currentAccountId`** must still load (no "could not be read" boot error) → `#[serde(default)]`; test in Task 1.
2. **Hiding the terminal must not kill shells.** `useTerminal` closes the PTY when a `TerminalView` unmounts, so the closed panel keeps views mounted (`hidden`), never conditionally rendered; test in Task 5.
3. **Window stays invisible if boot fails.** With `visible: false`, the boot-error path must also show the window; test in Task 2.
4. **Current account deleted or never authenticated** → user menu falls back (first authenticated, else first, else "No account") with no crash; test in Task 3.
5. **Saved `leftWidth` above 240 from an older config** (e.g. 300) → clamped to 240 on hydrate; test in Task 3.

---

### Task 1: Persist `currentAccountId`, new left-width default

**Files:**
- Modify: `src-tauri/src/config.rs` (`UiState`, its `Default`, tests module)
- Modify: `src/lib/types.ts` (`UiState`)
- Modify: test fixtures that build a `UiState` (`src/store/layout.test.ts` `base`, `src/components/shell/AppShell.test.tsx`)

**Interfaces:**
- Produces: Rust `UiState { left_width, right_width, terminal_height, terminal_collapsed, current_account_id: Option<String> }` serialised as `currentAccountId` (absent ⇒ `None`). TS `UiState.currentAccountId: string | null`. Rust default `left_width: 240`.

- [ ] **Step 1: Failing Rust tests** in `config.rs` tests:
  - `ui_state_without_current_account_loads`: `serde_json::from_str::<UiState>(r#"{"leftWidth":220,"rightWidth":320,"terminalHeight":240,"terminalCollapsed":false}"#)` is `Ok` with `current_account_id == None`.
  - `ui_state_default_left_width_is_240`: `UiState::default().left_width == 240`.
- [ ] **Step 2:** `cargo test ui_state` → both FAIL (missing field / 220).
- [ ] **Step 3:** Add `#[serde(default)] pub current_account_id: Option<String>`; default `left_width: 240`, `current_account_id: None`. TS: `currentAccountId: string | null`; add `currentAccountId: null` to test fixtures.
- [ ] **Step 4:** `cargo test` and `npx vitest run` and `npx tsc --noEmit` → all pass.
- [ ] **Step 5:** Stop for the author.

### Task 2: Window chrome and desktop defaults

**Files:**
- Modify: `src-tauri/tauri.conf.json` (main window)
- Modify: `src-tauri/capabilities/default.json`
- Modify: `src/lib/conduit.ts`, `src/lib/conduit.test.ts`
- Modify: `src/main.tsx`
- Modify: `src/styles/globals.css`, `src/styles/tokens/darwin.css`, `src/styles/tokens/win32.css`, `src/styles/tokens/base.css`
- Modify: `index.html` (a `<style>html{background:#0a0a0a}</style>` in `<head>`, so the first paint is dark)

**Interfaces:**
- Produces: `conduit.app.showWindow(): Promise<void>` (uses `getCurrentWindow().show()` from `@tauri-apps/api/window`, inside `conduit.ts` only). `conduit.app.startDragging(): Promise<void>` is **not** needed — use `data-tauri-drag-region` attribute.
- Produces: shadcn sidebar variables mapped in `base.css`: `--sidebar`, `--sidebar-foreground`, `--sidebar-primary`, `--sidebar-primary-foreground`, `--sidebar-accent`, `--sidebar-accent-foreground`, `--sidebar-border`, `--sidebar-ring` → `--ds-chrome-*` / `--ds-text-*` tokens; and matching `--color-sidebar*` entries in `@theme`.

- [ ] **Step 1: Failing test** in `conduit.test.ts`: `test("showWindow shows the current window")` — mock `@tauri-apps/api/window` `getCurrentWindow` returning `{ show: vi.fn().mockResolvedValue(undefined) }`; `await conduit.app.showWindow()`; expect `show` called once.
- [ ] **Step 2:** `npx vitest run src/lib/conduit.test.ts` → FAIL.
- [ ] **Step 3:** Implement `showWindow`. Create `src/lib/reveal.ts` exporting `revealWindow(): void` = `requestAnimationFrame(() => conduit.app.showWindow().catch(console.error))`. Failing-then-passing test `src/lib/reveal.test.ts`: `"revealWindow shows the window on the next frame"` (stub rAF; `showWindow` not called before the frame, called once after).
- [ ] **Step 4:** In `main.tsx`, call `revealWindow()` after `root.render(...)` in **both** the success and `BootError` paths (`main.tsx` self-boots, so this is checked in review — Review Focus 3).
- [ ] **Step 5: Config.** Main window: `"visible": false`, `"titleBarStyle": "Overlay"`, `"hiddenTitle": true`, `"backgroundColor": "#0a0a0a"`. Capabilities add `"core:window:allow-show"`, `"core:window:allow-start-dragging"`.
- [ ] **Step 6: Dark tokens.** Replace the light values in `darwin.css` and `win32.css` with shadcn neutral dark: chrome-bg `#0a0a0a`, chrome-border `#262626`, chrome-hover `#1f1f1f`, chrome-active `#262626`, surface `#171717`, surface-elevated `#1f1f1f`, surface-hover `#262626`, surface-muted `#1a1a1a`, border-subtle `#262626`, border-focus `#525252`, text-primary `#fafafa`, text-secondary `#d4d4d4`, text-muted `#a3a3a3`, text-faint `#525252`. Win32 may differ by a shade; keep keys identical. Add the sidebar mapping (Interfaces).
- [ ] **Step 7: Desktop CSS** in `globals.css`: `html, body { overscroll-behavior: none; }`; `body { user-select: none; -webkit-user-select: none; }`; re-enable `user-select: text` for `input, textarea, [contenteditable], .xterm, .selectable`. Change `.titlebar-macos-padding` darwin `padding-left` to `5rem` only when on darwin (already) — keep.
- [ ] **Step 8:** `npx vitest run`, `npx tsc --noEmit`, `cargo build` → pass. Manual: `cargo tauri dev` — no white flash, dark app, traffic lights over the top bar.
- [ ] **Step 9:** Stop for the author.

### Task 3: Layout store and current account

**Files:**
- Modify: `src/store/layout.ts`, `src/store/layout.test.ts`
- Modify: `src/store/accounts.ts`; Create: `src/store/accounts.test.ts`

**Interfaces:**
- Consumes: `UiState.currentAccountId` (Task 1).
- Produces:
  - `useLayout` actions: `setLeftWidth` clamps **180–240**; `hydrate(ui)` clamps `leftWidth` to 180–240 and forces `terminalCollapsed: true`; `openTerminal(): void`, `closeTerminal(): void` (keep `toggleTerminal`); `setCurrentAccount(id: string): void` (saves).
  - `resolveCurrentAccount(accounts: AccountView[], id: string | null): AccountView | null` in `src/store/accounts.ts`; hook `useCurrentAccount(): AccountView | null` combining both stores.
  - `startLogin` uses `openTerminal()` instead of the collapsed check.

- [ ] **Step 1: Failing tests** (`layout.test.ts`):
  - `"clamps left width to 180-240"`: `setLeftWidth(100)` → 180; `setLeftWidth(400)` → 240 (replace the 360 test).
  - `"hydrate starts with the terminal closed"`: `hydrate({ ...base, terminalCollapsed: false })` → `terminalCollapsed === true`.
  - `"hydrate clamps an old wide left width"`: `hydrate({ ...base, leftWidth: 300 })` → 240. (Update the existing `"hydrate does not save"` test, which uses 300, to 200.)
  - `"setCurrentAccount saves the id"`: after 300ms, `conduit.ui.set` called with `currentAccountId: "a2"`.
  - `"openTerminal / closeTerminal"` set `terminalCollapsed` false / true.
- [ ] **Step 2: Failing tests** (`accounts.test.ts`, mock `@/lib/conduit`), `resolveCurrentAccount`:
  - id matches → that account.
  - id `null` → first `authenticated` account.
  - id of a removed account → first authenticated.
  - none authenticated → first account.
  - empty list → `null`.
- [ ] **Step 3:** `npx vitest run src/store` → new tests FAIL.
- [ ] **Step 4:** Implement per Interfaces.
- [ ] **Step 5:** `npx vitest run` → pass (fix any test that relied on the terminal being open after hydrate by calling `openTerminal()`).
- [ ] **Step 6:** Stop for the author.

### Task 4: shadcn sidebar + LeftSidebar with bottom row and UserMenu

**Files:**
- Create (via CLI): `src/components/ui/sidebar.tsx`, `tooltip.tsx`, `avatar.tsx` and whatever they require (`sheet`, `skeleton`, `src/hooks/use-mobile.ts`). Run `npx shadcn@latest add sidebar tooltip avatar`; do not overwrite existing `button`, `input`, `separator` (answer "no" / `--overwrite=false`), then check the diff of anything it changed.
- Create: `src/components/shell/LeftSidebar.tsx` (replaces `LeftMenu.tsx`; delete `LeftMenu.tsx`)
- Create: `src/components/shell/UserMenu.tsx`, `src/components/shell/UserMenu.test.tsx`
- Create: `src/components/shell/LeftSidebar.test.tsx`

**Interfaces:**
- Consumes: `useLayout` (`ui.leftWidth`, `ui.terminalCollapsed`, `toggleTerminal`, `menuItem`, `selectMenu`, `setCurrentAccount`), `useCurrentAccount`, `useAccounts` (Task 3).
- Produces: `LeftSidebar({ onSettingsClick, onAddAccount, onManageAccounts }: { onSettingsClick: () => void; onAddAccount: () => void; onManageAccounts: () => void })`. `UserMenu({ onAddAccount, onManageAccounts })`.

Layout of the sidebar footer: a flex row, `gap-2`, height 64px. Column 1: `flex flex-col` of two `Button variant="ghost" size="icon"` at `size-8` (32×32) with lucide `SquareTerminal` (aria-label "Terminal", `aria-pressed={!terminalCollapsed}`) and `Settings` (aria-label "Settings"), each wrapped in a Tooltip. Column 2: `UserMenu`, `flex-1 min-w-0`, full height. Menu items Issues (`ListTodo`) / Planner (`Map`) keep `aria-current="page"` and the nav `aria-label="Main menu"`. Sidebar width comes from `leftWidth` via `--sidebar-width` on `SidebarProvider` (dynamic value, allowed); `variant="inset"`, `collapsible="none"`.

- [ ] **Step 1: Failing tests** `LeftSidebar.test.tsx`:
  - `"Terminal button toggles the terminal"`: click "Terminal" → `terminalCollapsed === false` and `aria-pressed="true"`; click again → true.
  - `"Settings button calls onSettingsClick"`.
  - `"menu items switch the current page"` (port from AppShell test).
- [ ] **Step 2: Failing tests** `UserMenu.test.tsx` (seed `useAccounts` with two accounts, a1 authenticated `w@x.com` alias "Work", a2 not):
  - `"shows the current account alias and email"` → "Work", "w@x.com".
  - `"switching accounts sets the current account"`: open menu, click "Personal" → `ui.currentAccountId === "a2"`; trigger now shows "Personal".
  - `"shows No account when there are none"`.
  - `"Add account… and Manage accounts… call their handlers"`.
- [ ] **Step 3:** `npx vitest run src/components/shell` → FAIL.
- [ ] **Step 4:** Install shadcn components, implement `LeftSidebar`, `UserMenu` (uses existing `dropdown-menu`; account color as a dot with `style={{ backgroundColor: a.color }}`; email `truncate`; lucide `ChevronsUpDown`; `Check` on current).
- [ ] **Step 5:** `npx vitest run`, `npx tsc --noEmit` → pass.
- [ ] **Step 6:** Stop for the author.

### Task 5: AppShell, TopBar, MainArea card, TerminalPanel

**Files:**
- Modify: `src/components/shell/AppShell.tsx`, `AppShell.test.tsx`
- Modify: `src/components/shell/TopBar.tsx`, `MainArea.tsx`, `TerminalPanel.tsx`

**Interfaces:**
- Consumes: `LeftSidebar` (Task 4), `openTerminal`/`closeTerminal` (Task 3).
- Produces: `AppShell({ onSettingsClick, onAddAccount, onManageAccounts })` (same three callbacks, forwarded to `LeftSidebar`). `TopBar()` takes no props. `resetAutoOpen` is removed.

Behavior:
- AppShell: `SidebarProvider` wraps `LeftSidebar` + `SidebarInset`; the inset holds TopBar, then a row of [card (MainArea + TerminalPanel)] [RightSidebar]. Keep the left `ResizeHandle` on the sidebar's right edge.
- TopBar: `data-tauri-drag-region`, `titlebar-macos-padding`, no Accounts button. Project picker, search, Connect board unchanged.
- MainArea card: `rounded-xl border bg-card` with margin `m-2` from neighbours; flex column; terminal panel docked at its bottom with a top border.
- TerminalPanel: the whole panel gets `hidden={terminalCollapsed}` (no tab bar when closed) but **stays mounted** so `TerminalView`s and PTYs survive. When it becomes open with `tabs.length === 0`, add "Shell 1" (every time, not once per session). Replace the ▾/▴ button with an `X` icon button aria-label "Close terminal" calling `closeTerminal()`. Tabs/new-shell/close-tab unchanged.

- [ ] **Step 1: Update/Failing tests** `AppShell.test.tsx` (hydrate with `terminalCollapsed: false` now yields closed — tests open via the Terminal button):
  - `"terminal is closed at launch"`: no `region` named "Terminal" visible (`queryByRole("region", { name: "Terminal" })` is null — hidden elements are excluded by default), `conduit.terminal.open` not called, no tabs.
  - `"Terminal button opens Shell 1; Close terminal hides it without closing shells"`: click "Terminal" → tab "Shell 1" exists; click "Close terminal" → region hidden, `useTerminals.getState().tabs.length === 1`, `conduit.terminal.close` not called.
  - `"reopening after closing every shell starts a new Shell"`: open, close Shell 1 tab, close panel, open → one tab exists.
  - Keep `"shows Issues as current with its empty state"` minus the Accounts button; remove the collapse-toggle test.
- [ ] **Step 2:** `npx vitest run src/components/shell` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npx vitest run`, `npx tsc --noEmit` → pass.
- [ ] **Step 5:** Stop for the author.

### Task 6: SettingsDialog and App wiring

**Files:**
- Create: `src/components/settings/SettingsDialog.tsx`, `SettingsDialog.test.tsx`
- Modify: `src/components/accounts/AccountsDialog.tsx` → extract its body into `src/components/accounts/AccountsSection.tsx` (`AccountsSection({ active }: { active: boolean })`, `active` drives the reload-on-open effect); delete `AccountsDialog.tsx`; move `AccountsDialog.test.tsx` → `AccountsSection.test.tsx` rendering it inside `SettingsDialog`.
- Modify: `src/App.tsx`, `src/App.test.tsx`

**Interfaces:**
- Consumes: `AppShell({ onSettingsClick, onAddAccount, onManageAccounts })` (Task 5).
- Produces: `SettingsDialog({ open, onOpenChange, focusAddAccount }: { open: boolean; onOpenChange: (o: boolean) => void; focusAddAccount?: boolean })`, title "Settings", one section headed "Accounts". `focusAddAccount` focuses the alias input on open.

App: one `settingsOpen` state; `onSettingsClick` and `onManageAccounts` open it; `onAddAccount` opens it with `focusAddAccount`.

- [ ] **Step 1: Failing tests:** all existing AccountsDialog tests pass against `SettingsDialog` (rename file, swap the rendered component). New `SettingsDialog.test.tsx`: `"shows the Accounts section"`; `"focusAddAccount focuses the alias field"`. `App.test.tsx`: `"renders the layout shell"` asserts the "Settings" button and the "Main menu" nav (no "Accounts" button); `"Settings button opens the Settings dialog"`.
- [ ] **Step 2:** `npx vitest run` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npx vitest run`, `npx tsc --noEmit`, `npm run build`, `cargo test` → all pass.
- [ ] **Step 5: Manual check** with `cargo tauri dev` (use the Tauri MCP server to screenshot): dark shell, traffic lights inside the top bar and window draggable by it, sidebar ≤ 240px, bottom row = 2 stacked 32×32 icons + account menu, terminal closed at launch and toggled by the icon, login still opens the terminal, Windows unaffected by `titleBarStyle`.
- [ ] **Step 6:** Stop for the author.
