import { beforeEach, expect, test, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("@/lib/conduit", () => ({
  conduit: {
    ui: { set: vi.fn().mockResolvedValue(undefined) },
    terminal: { open: vi.fn(), close: vi.fn().mockResolvedValue(undefined) },
  },
}));

vi.mock("@/hooks/useTerminal", () => ({ useTerminal: () => ({ current: null }) }));

import { conduit } from "@/lib/conduit";
import { useLayout } from "@/store/layout";
import { resetShellCounter, useTerminals } from "@/store/terminals";
import { AppShell } from "./AppShell";

beforeEach(() => {
  vi.clearAllMocks();
  useTerminals.setState({ tabs: [], activeId: null });
  resetShellCounter();
  useLayout.getState().hydrate({
    leftWidth: 240,
    rightWidth: 320,
    terminalHeight: 280,
    terminalCollapsed: false,
    currentAccountId: null,
  });
  useLayout.setState({ menuItem: "issues" });
});

const shell = () => render(<AppShell onSettingsClick={vi.fn()} onAddAccount={vi.fn()} onManageAccounts={vi.fn()} />);

test("shows Issues as current with its empty state", () => {
  shell();
  expect(screen.getByRole("button", { name: "Issues" })).toHaveAttribute("aria-current", "page");
  expect(screen.getByText("Add a project to see its issues")).toBeInTheDocument();
  expect(screen.getByText("Running tasks")).toBeInTheDocument();
  expect(screen.getByText("No runs yet")).toBeInTheDocument();
  expect(screen.getByText("No projects")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Connect board" })).not.toBeInTheDocument();
});

test("Planner shows its placeholder", async () => {
  shell();
  await userEvent.click(screen.getByRole("button", { name: "Planner" }));
  expect(screen.getByText("Planner canvas comes later")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Planner" })).toHaveAttribute("aria-current", "page");
});

test("terminal is closed at launch", () => {
  shell();
  expect(screen.queryByRole("region", { name: "Terminal" })).not.toBeInTheDocument();
  expect(conduit.terminal.open).not.toHaveBeenCalled();
  expect(useTerminals.getState().tabs).toHaveLength(0);
});

test("Terminal button opens Shell 1; Close terminal hides it without closing shells", async () => {
  shell();
  await userEvent.click(screen.getByRole("button", { name: "Terminal" }));
  expect(screen.getByRole("region", { name: "Terminal" })).toBeInTheDocument();
  expect(screen.getByRole("tab", { name: "Shell 1" })).toHaveAttribute("aria-selected", "true");
  await userEvent.click(screen.getByRole("button", { name: "Close terminal" }));
  expect(screen.queryByRole("region", { name: "Terminal" })).not.toBeInTheDocument();
  // Still mounted (hidden): unmounting a TerminalView would kill its shell.
  expect(document.querySelector('section[aria-label="Terminal"]')).toBeInTheDocument();
  expect(useTerminals.getState().tabs).toHaveLength(1);
  expect(conduit.terminal.close).not.toHaveBeenCalled();
});

test("+ adds a shell and closing tabs removes them", async () => {
  shell();
  await userEvent.click(screen.getByRole("button", { name: "Terminal" }));
  await userEvent.click(screen.getByRole("button", { name: "New shell" }));
  expect(screen.getByRole("tab", { name: "Shell 2" })).toHaveAttribute("aria-selected", "true");
  await userEvent.click(screen.getByRole("button", { name: "Close Shell 2" }));
  await userEvent.click(screen.getByRole("button", { name: "Close Shell 1" }));
  expect(screen.queryByRole("tab")).not.toBeInTheDocument();
});

test("reopening after closing every shell starts a new Shell", async () => {
  shell();
  await userEvent.click(screen.getByRole("button", { name: "Terminal" }));
  await userEvent.click(screen.getByRole("button", { name: "Close Shell 1" }));
  await userEvent.click(screen.getByRole("button", { name: "Close terminal" }));
  await userEvent.click(screen.getByRole("button", { name: "Terminal" }));
  expect(useTerminals.getState().tabs).toHaveLength(1);
});
