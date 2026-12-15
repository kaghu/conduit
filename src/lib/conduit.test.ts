import { afterEach, expect, test, vi } from "vitest";
import { clearMocks, mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { conduit } from "@/lib/conduit";
import type { AccountView, UiState } from "@/lib/types";

afterEach(() => clearMocks());

test("accounts.create calls accounts_create and returns the view", async () => {
  const view: AccountView = {
    id: "11111111-1111-4111-8111-111111111111",
    alias: "Work",
    color: "#112233",
    authMethod: "email",
    createdAt: "2026-12-15T00:00:00Z",
    authenticated: false,
    email: null,
  };
  const spy = vi.fn((_cmd: string, _args: unknown) => view);
  mockIPC((cmd, args) => spy(cmd, args));
  const out = await conduit.accounts.create("Work", "#112233", "email");
  expect(spy).toHaveBeenCalledWith("accounts_create", {
    alias: "Work",
    color: "#112233",
    authMethod: "email",
  });
  expect(out).toEqual(view);
});

test("ui.set passes { ui } unchanged", async () => {
  const ui: UiState = {
    leftWidth: 1,
    rightWidth: 2,
    terminalHeight: 3,
    terminalCollapsed: true,
    currentAccountId: null,
  };
  const spy = vi.fn((_cmd: string, _args: unknown) => undefined);
  mockIPC((cmd, args) => spy(cmd, args));
  await conduit.ui.set(ui);
  expect(spy).toHaveBeenCalledWith("ui_set", { ui });
});

test("terminal.write calls terminal_write", async () => {
  const spy = vi.fn((_cmd: string, _args: unknown) => undefined);
  mockIPC((cmd, args) => spy(cmd, args));
  await conduit.terminal.write("t1", "ls\r");
  expect(spy).toHaveBeenCalledWith("terminal_write", { id: "t1", data: "ls\r" });
});

test("a string rejection becomes an Error", async () => {
  mockIPC(() => {
    throw "Claude CLI not found";
  });
  const p = conduit.accounts.login("x", 80, 24, () => {});
  await expect(p).rejects.toBeInstanceOf(Error);
  await expect(p).rejects.toThrow("Claude CLI not found");
});

test("showWindow shows the current window", async () => {
  mockWindows("main");
  const spy = vi.fn();
  mockIPC((cmd, args) => spy(cmd, args));
  await conduit.app.showWindow();
  expect(spy).toHaveBeenCalledWith("plugin:window|show", { label: "main" });
});
