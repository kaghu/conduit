import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("@/lib/conduit", () => ({
  conduit: { ui: { set: vi.fn().mockResolvedValue(undefined) } },
}));

import { conduit } from "@/lib/conduit";
import { useLayout } from "./layout";

const base = { leftWidth: 240, rightWidth: 320, terminalHeight: 280, terminalCollapsed: true, currentAccountId: null };

describe("useLayout", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(conduit.ui.set).mockClear();
    useLayout.getState().hydrate(base);
    useLayout.setState({ menuItem: "issues" });
  });
  afterEach(() => {
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
  });

  test("clamps left width to 180-240", () => {
    useLayout.getState().setLeftWidth(100);
    expect(useLayout.getState().ui.leftWidth).toBe(180);
    useLayout.getState().setLeftWidth(400);
    expect(useLayout.getState().ui.leftWidth).toBe(240);
  });

  test("hydrate starts with the terminal closed", () => {
    useLayout.getState().hydrate({ ...base, terminalCollapsed: false });
    expect(useLayout.getState().ui.terminalCollapsed).toBe(true);
  });

  test("hydrate clamps an old wide left width", () => {
    useLayout.getState().hydrate({ ...base, leftWidth: 300 });
    expect(useLayout.getState().ui.leftWidth).toBe(240);
  });

  test("openTerminal / closeTerminal set collapsed", () => {
    useLayout.getState().openTerminal();
    expect(useLayout.getState().ui.terminalCollapsed).toBe(false);
    useLayout.getState().closeTerminal();
    expect(useLayout.getState().ui.terminalCollapsed).toBe(true);
  });

  test("setCurrentAccount saves the id", () => {
    useLayout.getState().setCurrentAccount("a2");
    expect(useLayout.getState().ui.currentAccountId).toBe("a2");
    vi.advanceTimersByTime(300);
    expect(conduit.ui.set).toHaveBeenCalledWith({ ...base, currentAccountId: "a2" });
  });

  test("clamps right width to 260-560", () => {
    useLayout.getState().setRightWidth(10);
    expect(useLayout.getState().ui.rightWidth).toBe(260);
    useLayout.getState().setRightWidth(9999);
    expect(useLayout.getState().ui.rightWidth).toBe(560);
  });

  test("clamps terminal height to 120..70% of window height", () => {
    vi.stubGlobal("innerHeight", 1000);
    useLayout.getState().setTerminalHeight(10);
    expect(useLayout.getState().ui.terminalHeight).toBe(120);
    useLayout.getState().setTerminalHeight(5000);
    expect(useLayout.getState().ui.terminalHeight).toBe(700);
    vi.unstubAllGlobals();
  });

  test("toggleTerminal flips collapsed", () => {
    useLayout.getState().toggleTerminal();
    expect(useLayout.getState().ui.terminalCollapsed).toBe(false);
    useLayout.getState().toggleTerminal();
    expect(useLayout.getState().ui.terminalCollapsed).toBe(true);
  });

  test("selectMenu changes the menu item", () => {
    useLayout.getState().selectMenu("planner");
    expect(useLayout.getState().menuItem).toBe("planner");
  });

  test("saves once, 300ms after the last change", () => {
    useLayout.getState().setLeftWidth(200);
    vi.advanceTimersByTime(299);
    expect(conduit.ui.set).not.toHaveBeenCalled();
    useLayout.getState().setLeftWidth(210);
    vi.advanceTimersByTime(299);
    expect(conduit.ui.set).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(conduit.ui.set).toHaveBeenCalledTimes(1);
    expect(conduit.ui.set).toHaveBeenCalledWith({ ...base, leftWidth: 210 });
  });

  test("hydrate does not save", () => {
    useLayout.getState().hydrate({ ...base, leftWidth: 200 });
    vi.advanceTimersByTime(1000);
    expect(conduit.ui.set).not.toHaveBeenCalled();
    expect(useLayout.getState().ui.leftWidth).toBe(200);
  });
});

describe("flushSave", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(conduit.ui.set).mockClear();
    useLayout.getState().hydrate(base);
  });
  afterEach(() => {
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
  });

  test("saves a pending change immediately, once", async () => {
    const { flushSave } = await import("./layout");
    useLayout.getState().setLeftWidth(222);
    flushSave();
    expect(conduit.ui.set).toHaveBeenCalledTimes(1);
    expect(conduit.ui.set).toHaveBeenCalledWith({ ...base, leftWidth: 222 });
    vi.advanceTimersByTime(1000);
    expect(conduit.ui.set).toHaveBeenCalledTimes(1);
  });

  test("does nothing when nothing is pending", async () => {
    const { flushSave } = await import("./layout");
    flushSave();
    expect(conduit.ui.set).not.toHaveBeenCalled();
  });
});
