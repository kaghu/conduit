import { create } from "zustand";
import { conduit } from "@/lib/conduit";
import type { TerminalEvent } from "@/lib/types";

export type OpenFn = (
  cols: number,
  rows: number,
  onEvent: (e: TerminalEvent) => void,
) => Promise<string>;

export interface TerminalTab {
  /** Frontend id. The tab mounts before the backend terminal exists. */
  id: string;
  title: string;
  kind: "shell" | "login";
  exited: boolean;
  /** Backend terminal id, set once `open` resolves. */
  terminalId: string | null;
  /** Custom opener (login tabs). Shell tabs use conduit.terminal.open. */
  open?: OpenFn;
  /** Backend terminal is owned outside the view; unmounting never closes it. */
  external?: boolean;
}

export interface NewTab {
  kind: "shell" | "login";
  title?: string;
  open?: OpenFn;
  external?: boolean;
}

let shellCounter = 0;
/** Test helper. */
export function resetShellCounter() {
  shellCounter = 0;
}

interface TerminalsState {
  tabs: TerminalTab[];
  activeId: string | null;
  add: (tab: NewTab) => string;
  close: (id: string) => void;
  setActive: (id: string) => void;
  markExited: (id: string) => void;
  setTerminalId: (id: string, terminalId: string) => void;
}

export const useTerminals = create<TerminalsState>((set, get) => ({
  tabs: [],
  activeId: null,
  add: (tab) => {
    const id = crypto.randomUUID();
    const title = tab.title ?? (tab.kind === "shell" ? `Shell ${++shellCounter}` : "Terminal");
    set((s) => ({
      tabs: [
        ...s.tabs,
        { id, title, kind: tab.kind, exited: false, terminalId: null, open: tab.open, external: tab.external },
      ],
      activeId: id,
    }));
    return id;
  },
  close: (id) => {
    const { tabs, activeId } = get();
    const idx = tabs.findIndex((t) => t.id === id);
    if (idx < 0) return;
    const tab = tabs[idx];
    if (tab.terminalId) {
      conduit.terminal.close(tab.terminalId).catch((e: unknown) => console.error("terminal_close failed", e));
    }
    const rest = tabs.filter((t) => t.id !== id);
    const next = activeId === id ? (tabs[idx + 1] ?? tabs[idx - 1] ?? null)?.id ?? null : activeId;
    set({ tabs: rest, activeId: next });
  },
  setActive: (id) => set({ activeId: id }),
  markExited: (id) =>
    set((s) => ({ tabs: s.tabs.map((t) => (t.id === id ? { ...t, exited: true } : t)) })),
  setTerminalId: (id, terminalId) =>
    set((s) => ({ tabs: s.tabs.map((t) => (t.id === id ? { ...t, terminalId } : t)) })),
}));
