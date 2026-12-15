import { create } from "zustand";
import { conduit } from "@/lib/conduit";
import type { UiState } from "@/lib/types";

export type MenuItem = "issues" | "planner";

const SAVE_DELAY_MS = 300;
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

let saveTimer: ReturnType<typeof setTimeout> | undefined;

let pendingGet: (() => LayoutState) | null = null;

function doSave(get: () => LayoutState) {
  conduit.ui.set(get().ui).catch((e: unknown) => console.error("ui_set failed", e));
}

/** Save immediately if a debounced save is pending (used on quit). */
export function flushSave() {
  if (!pendingGet) return;
  clearTimeout(saveTimer);
  const get = pendingGet;
  pendingGet = null;
  doSave(get);
}

function scheduleSave(get: () => LayoutState) {
  pendingGet = get;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    pendingGet = null;
    doSave(get);
  }, SAVE_DELAY_MS);
}

interface LayoutState {
  ui: UiState;
  menuItem: MenuItem;
  hydrate: (ui: UiState) => void;
  setLeftWidth: (px: number) => void;
  setRightWidth: (px: number) => void;
  setTerminalHeight: (px: number) => void;
  toggleTerminal: () => void;
  selectMenu: (item: MenuItem) => void;
}

export const useLayout = create<LayoutState>((set, get) => {
  const update = (patch: Partial<UiState>) => {
    set((s) => ({ ui: { ...s.ui, ...patch } }));
    scheduleSave(get);
  };
  return {
    ui: { leftWidth: 220, rightWidth: 320, terminalHeight: 240, terminalCollapsed: false },
    menuItem: "issues",
    hydrate: (ui) => set({ ui }),
    setLeftWidth: (px) => update({ leftWidth: clamp(px, 180, 360) }),
    setRightWidth: (px) => update({ rightWidth: clamp(px, 260, 560) }),
    setTerminalHeight: (px) =>
      update({ terminalHeight: clamp(px, 120, Math.max(120, 0.7 * window.innerHeight)) }),
    toggleTerminal: () => update({ terminalCollapsed: !get().ui.terminalCollapsed }),
    selectMenu: (menuItem) => set({ menuItem }),
  };
});
