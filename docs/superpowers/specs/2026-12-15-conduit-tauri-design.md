# Conduit on Tauri — design

Date: 2026-12-15
Branch: `feat/moving-to-tauri`
Status: draft, awaiting approval

## Intent

Conduit becomes the control center of a personal software factory: connect to the
issue boards you work with, pull their issues, see the details, and run them with
Claude, across multiple Claude accounts. The current Electron app is replaced by a
fresh Tauri app built on the same branch from scratch.

**Why:** the app must be as fast and as light on RAM as possible. Electron's
Chromium + Node runtime is the overhead being removed.

**Audience:** the author only, for now. No installers, auto-update or code signing.

## Goals

- Fresh Tauri 2 app with a Rust backend; no Node runtime at app level.
- Multiple Claude accounts (must-have), each isolated in its own Claude config dir.
  Accounts already logged in through the Electron app appear without logging in again.
- Connect issue boards through built-in adapters: Jira first, Notion second, more
  added over time.
- Browse a project's issues by status, view details, run an issue with Claude.
- Bottom terminal panel: plain shell.
- Planner canvas, so plans are visible.
- Tracker tokens stored only in each machine's OS keychain.
- Works on Windows and macOS.

## Non-goals

- Distribution: installers, auto-update, signing, multi-user.
- Linux.
- User-defined trackers or generic "any MCP server as a board". Only supported
  trackers can be connected as boards.
- Conduit managing general MCP servers. Those live in each account's Claude config.
- Writing back to trackers (status, comments, PR links). Read-only for now.
- The full planner of the Electron app (chat agent, execution stack). Only the
  canvas comes over.
- OAuth sign-in for trackers. Tokens only, for now.
- Infisical inside Conduit. Conduit has no Infisical code, key or setup screen.
- Final visual design. The author designs it in Figma; the first build uses
  placeholders.

## Anti-goals (failure even if it works)

- Spending Claude tokens to read or translate tracker data. Loading boards and
  issues must cost zero tokens.
- Credentials reaching the UI layer, plain config files, Claude runs or terminal
  shells.
- Breaking the Electron app, which is still in use alongside the new one.
- Heavy idle RAM / sluggish UI. Speed and memory are the reason for the rewrite.

## Constraints

- Tauri uses the system webview: WebView2 on Windows, WebKit on macOS. Both must
  work. Rendering can differ between them.
- Each `claude` process Conduit spawns costs its own memory. Tauri removes app
  overhead, not per-session cost.
- The Electron app keeps running against `~/.conduit`. The new app must not change
  `~/.conduit/conduit.json` or `~/.conduit/plans/`.
- Old code remains on `main` and remote branches. Pieces worth keeping are copied
  back from there (`git show main:<path>`).

## Approaches considered

1. **Tauri 2, web UI in React, Rust backend in-process.** *Chosen.* Reuses working
   UI pieces (xterm setup, shadcn components, design tokens, xyflow canvas).
   Backend modules are cleanly separated so they can later move into a daemon.
2. **Tauri 2 with a lighter UI framework (Solid/Svelte).** Marginally lighter, but
   rewrites every component; the webview and `claude` processes dominate RAM
   anyway. Not now; revisit if profiling points at React.
3. **Rust backend as a separate background service, Tauri window as client.**
   Runs survive closing the window. More moving parts up front. Option 1 is built
   so it can grow into this.
4. **Native Rust UI (GPUI, egui, Iced, Slint), no webview.** Lowest RAM, fastest
   rendering, but weakest for rich visualizations, harder to match Figma designs,
   and nothing carries over. Author's decision: web UI for now, measure and
   improve later.
5. **Node sidecar for the existing backend.** Rejected; reintroduces the RAM the
   rewrite is meant to remove.

React was chosen by the builder, not the author (the author asked whether React
is needed and left the framework open after choosing web UI).

## Decided by the author

- Fresh app, on `feat/moving-to-tauri`, everything removed first.
- Web UI on Tauri for now; performance checked and improved later.
- Multiple accounts are mandatory; existing logged-in accounts carry over.
- The new app uses its own config file; the Electron app stays in use.
- Built-in adapter per supported tracker; no Claude-based translation.
- Only supported issue trackers can be connected as boards. Adapters added over
  time. Jira (Cloud, API token) first, then Notion (integration token).
- Other MCP servers come from Claude itself (whatever an account has configured).
- Works on several machines. Tracker tokens are typed into Conduit's settings once
  per machine and stored in that machine's OS keychain.
- Infisical is outside this build (not set up yet). Later, a separate sync script
  may fill the same keychain entries on each machine; Conduit doesn't change.
- Each board's own statuses are shown, and the user switches between them.
- Layout (below), including the planner canvas and the bottom terminal.
- The terminal is a plain shell, not connected to Claude.
- A board can hold multiple projects; projects can map to different repos, so the
  repo is chosen per task.
- Run behavior (see "Running an issue").
- Windows + macOS.

## The app as you meet it

```
┌──────────────────┬──────────────────────────────────────────────┐
│ ⌕ Project ▾      │ top bar: search · tools                      │
├──────────────────┼──────────────────────────┬───────────────────┤
│ ● Issues         │ [Backlog][To Do][Done]   │ right sidebar     │
│   Planner        │ KEY-12  Fix login        │ Running tasks     │
│   …              │ KEY-15  Add export       │   (default)       │
│                  │                          │       ⇄           │
│                  ├──────────────────────────┤ Info panel        │
│                  │ terminal panel (shell)   │   (slides in)     │
└──────────────────┴──────────────────────────┴───────────────────┘
```

- **Top-left: project picker with search.** Lists the user's projects.
- **Top bar:** search and tools. There is no separate "Connect board" action.
- **Left sidebar:** the selected project's menu. The first item, **Issues**, is
  selected by default.
- **Main area:** whatever menu item is selected. Issues shows the issues of one
  status at a time, with a switcher listing that board's own statuses (e.g.
  Backlog, To Do, In Progress, Done).
- **Right sidebar:** running tasks by default; slides to an **info panel** for
  details (clicking an issue or a run opens it here). Info is always on the right;
  the left is always the menu.
- **Bottom terminal panel** between the sidebars, WebStorm-style: tabs,
  resizable, collapsible. Plain shell tabs; no account, no Claude.

### Boards come from the project

There is no separate "Connect board" feature. A project pulls its boards
automatically from its tracker. How a project is added (and where its tracker
token is entered) is designed in Plan 2.

### Running an issue

From an issue, Run → choose **repo folder** and **Claude account** → a Claude run
starts and appears in Running tasks; its output shows in the info panel.

- **Prompt:** the issue's title, description and comments. Attachments later.
  *(builder's call)*
- **Isolation:** each run gets its own git worktree and branch in the chosen repo,
  so several runs on one repo don't clash.
- **Permissions:** runs use Claude's normal permission mode. When a run needs
  approval it pauses, and the author approves or denies in the info panel.
- **Follow-ups:** a finished run can be continued with follow-up messages in the
  same Claude session.
- **Tracker:** nothing is written back.
- Conduit remembers the last repo + account per project as the default, so repeat
  runs are one click. *(builder's call)*

### Planner

Only the canvas from the Electron app comes over (`components/planner/PlanCanvas.tsx`,
`lib/plan-layout.ts`, and the plan types it renders), so plans can be seen. The chat
agent, execution stack and ticket runs do not. It is a left-menu item.

## Architecture

### Frontend (webview)

React 19 + TypeScript + Tailwind 4 + Zustand + xterm.js + shadcn/ui + xyflow,
bundled by Vite. Talks to the backend only through a typed wrapper over Tauri
`invoke` (commands) and `listen` (events): one module, mirroring today's
`window.conduit` shape. No direct Tauri calls scattered in components.

Carried over from `main` where they fit: `hooks/useTerminal.ts`,
`components/ui/*`, `styles/tokens/*` (base, darwin, win32), and the planner canvas
pieces above.

### Backend (Rust, in the Tauri process)

Separate modules with narrow interfaces (so they can later move into a daemon):

| Module | Responsibility |
|---|---|
| `config` | The new app's own config file, `~/.conduit/conduit-tauri.json` *(name is builder's call)*: accounts, boards, projects, per-project run defaults, UI state. On first launch, accounts are imported read-only from `~/.conduit/conduit.json`. |
| `accounts` | Account CRUD; per-account `CLAUDE_CONFIG_DIR` at `~/.conduit/accounts/<uuid>/`, shared with the Electron app; auth status from `.claude.json` `oauthAccount`; login by spawning `claude` in a PTY. |
| `terminals` | PTYs via `portable-pty` for plain shell tabs (and account login); stream output as events; write/resize/close. |
| `claude` | Locate the `claude` binary on Windows and macOS; spawn and drive runs with streamed output, permission prompts and session resume. |
| `runs` | Worktree per run, run state, logs on disk, events to the UI (feeds Running tasks and the info panel). |
| `trackers` | Adapter trait + Jira adapter, then Notion. Calls each tracker's REST API directly. Normalizes into common `Issue`, `Status` and `Project` models. |
| `secrets` | Stores tracker tokens in the OS keychain only (Windows Credential Manager, macOS Keychain). A token is read only when an adapter calls its tracker. Tokens never cross into the webview, config files, Claude runs or terminal shells. Keychain entry names are stable and documented, so a later sync script can fill them. |
| `mcp_view` | Read-only listing of each account's MCP servers from its Claude config. |

### Tracker adapters

- One built-in adapter per tracker, implementing a shared trait: list projects,
  list statuses, list issues by status, get issue detail with comments.
- Adapters use the tracker's **REST API**, not its MCP server. *(Builder's call,
  proposed in conversation and not objected to.)* APIs return structured data
  that is fast and reliable to render; MCP tool output is text meant for a model.
  Claude runs can still use the tracker's MCP server via the account's Claude
  config.
- **Jira (Cloud):** email + API token. Statuses come from the project's workflow.
- **Notion:** integration token. Issues live in user-built databases, so connecting
  a Notion database includes a field-mapping step: which property is
  title/status/assignee/etc. Its statuses are the status property's options.

### Other MCP servers

Conduit does not add or manage them. Each account's Claude config (and claude.ai
connectors, for claude.ai-authenticated accounts) defines them; Conduit shows the
list per account and runs inherit them automatically.

## Repo reset

On `feat/moving-to-tauri`: delete everything except `.git` and this design doc.
Scaffold the Tauri 2 + React + Vite app. Replace `CLAUDE.md` with one describing
the Tauri app (the current one describes Electron).

## Left to the builder

- Exact Rust crates beyond those named, folder layout, command/event naming.
- Run output format in the info panel.
- Which status is selected by default when Issues opens.
- Where the planner canvas gets plan data from in this first build.
- Where a new terminal tab starts (folder).
- Placeholder styling until the Figma design lands.

## Open — to be settled with the author later

- Contents of the left menu beyond Issues and Planner.
- What top-bar search covers and what "tools" are.
- Accounts added in one app after the first import do not appear in the other.
