# Shell redesign (tauri-ui style) — design

Date: 2026-12-15 · Status: proposed · Comes before the rest of Plan 1 and Plans 2–4.

## Intent

Make Conduit feel like a polished desktop app before more screens are built on the
placeholder look. Reference: tauri-ui (agmmnn) — stock shadcn/ui, dark, inset sidebar,
content in a rounded card, desktop-ready defaults. This replaces the placeholder visuals;
the author's Figma design, when it lands, refines this rather than starting over.

## Goals

- Dark by default, shadcn neutral palette, routed through the existing token files
  (`src/styles/tokens/`), no second palette.
- macOS: no separate system title bar; traffic lights sit inside Conduit's top bar.
- Left sidebar as a shadcn-style inset sidebar, **max 240px**.
- Bottom of the left sidebar: account and settings (see Layout).
- Terminal panel hidden until opened from a button.
- Desktop defaults: no white flash on launch, no rubber-band scrolling, app-style text selection.

## Non-goals

- Light theme or a theme switcher.
- New features behind the new controls (settings content beyond what exists today).
- Custom window controls on Windows (native title bar stays there).
- tauri-ui's other batteries (debug panel, dashboard block, release workflow).

## Anti-goals

- Breaking the terminal or login flows that work today.
- Credentials or account details beyond alias/email/color reaching the UI.

## Layout

```
┌────────────────────────────────────────────────────────────────────┐
│ ● ● ●  [Project ▾]   [ Search…            ]                        │ ← top bar, drag region
├──────────────┬─────────────────────────────────────┬───────────────┤
│ Issues       │ ╭─────────────────────────────────╮ │ Running tasks │
│ Planner      │ │                                 │ │               │
│              │ │   main content (rounded card)   │ │ No runs yet   │
│              │ │                                 │ │               │
│              │ ├─────────────────────────────────┤ │               │
│              │ │ Shell 1  +                    ✕ │ │               │ ← only when opened
│              │ │ $ _                             │ │               │
│              │ ╰─────────────────────────────────╯ │               │
│ [>_] ┌────────────┐                               │               │
│ [⚙ ] │◉ Work      │                               │               │
│      │ me@x.com ▾ │                               │               │
│      └────────────┘                               │               │
└──────────────┴─────────────────────────────────────┴───────────────┘
```

### Left sidebar

- Width: resizable 180–240px, default 240px (clamp in `useLayout`, Rust default to match).
- Menu items (Issues, Planner) with lucide icons, shadcn sidebar menu styling.
- **Bottom row, two columns:**
  - Column 1: a vertical stack of at most two 32×32 icon buttons:
    1. **Terminal** — toggles the terminal panel (pressed state when open).
    2. **Settings** — opens the Settings dialog.
  - Column 2: the **user menu**, filling the rest of the width and the row's 64px height:
    avatar dot in the account color, alias, email (truncated) and a chevron.
    Opens a dropdown: the accounts list (check mark on the current one; click to switch),
    "Add account…", "Manage accounts…". With no accounts it reads "No account" and
    opens the same menu.

### Current account (new concept)

- `currentAccountId` added to `UiState`, persisted in `conduit-tauri.json` (Rust
  `config::UiState`, `src/lib/types.ts`).
- Default when unset or the account is gone: the first authenticated account, else the first account.
- Meaning today: the account shown in the user menu. Plan 3 uses it as the default
  account for new runs. Plain shell terminals stay account-free (CLAUDE.md rule).

### Top bar

- macOS: `titleBarStyle: "Overlay"`, `hiddenTitle: true`; the bar pads left for the traffic
  lights and is a drag region (`data-tauri-drag-region`, plus the window drag permission).
- Windows: native title bar unchanged; top bar sits below it.
- Contents: project picker, search. (Connect board was dropped: projects pull their boards automatically.) The "Accounts" button is removed
  (moved to the user menu and Settings).

### Main area

- Rounded card (`rounded-xl`, border, `bg-card`) inset from the sidebars, holding the
  main content and, below it, the terminal panel.

### Terminal panel

- Closed on every launch; opens from the sidebar Terminal button. When closed, it takes
  no space at all (no tab bar).
- Opening it with no tabs creates "Shell 1" (as today). The panel's ✕ closes the panel,
  not the shells; shells keep running while hidden.
- Starting a login still opens the panel.
- `terminalCollapsed` stays the stored field; it is forced to `true` at hydrate.
- Background stays `#0f0f0f`.

### Settings dialog

- Replaces `AccountsDialog` as the entry point; first (only) section is Accounts, with
  today's account list and add-account form. Later plans add sections.

### Desktop defaults

- No launch flash: window starts hidden (`visible: false`) and is shown once the first
  frame is painted; dark background colour on the window and `<html>`.
- `overscroll-behavior: none` on html/body.
- `user-select: none` on app chrome; text selection kept in inputs, the terminal and
  main content text.

## Approaches considered

1. **Restyle the current shell in place, adopt the shadcn `sidebar` component** (chosen):
   keeps the stores, terminal and account code; shadcn's sidebar gives the inset look and
   keyboard behavior for free; it lives under `src/components/ui/` per the rules.
2. **Scaffold a new tauri-ui project and port Conduit into it:** brings tauri-ui's look
   verbatim but throws away the working scaffold, config and tests for a template that is
   just stock shadcn — nothing gained.
3. **Hand-roll the sidebar without the shadcn component:** fewer dependencies but
   re-implements what shadcn ships, and drifts from the "shadcn/ui under components/ui" rule.

## Constraints

- All rules in CLAUDE.md: backend only via `src/lib/conduit.ts`, Tailwind only, tokens
  as the single palette, shadcn under `src/components/ui/`, Windows + macOS only.
- New dependencies limited to what shadcn's `sidebar`, `tooltip`, `avatar` components
  pull in, plus `lucide-react` icons if not already present.
- The Tauri window permissions needed for drag and show/hide.

## Left to the builder

- Exact token values for the dark palette (shadcn neutral dark as the base).
- Icon choices, hover/press states, focus rings.
- Whether the sidebar's collapse-to-icons mode is wired (not required).
- Updating existing tests (`AppShell.test.tsx` etc.) to the new structure, and new tests
  for: terminal closed at launch, toggle button, current-account fallback, user menu switching.
