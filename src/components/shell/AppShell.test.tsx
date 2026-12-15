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

import { useLayout } from "@/store/layout";
import { resetShellCounter, useTerminals } from "@/store/terminals";
import { resetAutoOpen } from "./TerminalPanel";
import { AppShell } from "./AppShell";

beforeEach(() => {
  useTerminals.setState({ tabs: [], activeId: null });
  resetAutoOpen();
  resetShellCounter();
  useLayout.getState().hydrate({
    leftWidth: 240,
    rightWidth: 320,
    terminalHeight: 280,
    terminalCollapsed: false,
  });
  useLayout.setState({ menuItem: "issues" });
});

test("shows Issues as current with its empty state", () => {
  render(<AppShell />);
  expect(screen.getByRole("button", { name: "Issues" })).toHaveAttribute("aria-current", "page");
  expect(screen.getByText("Connect a board to see issues")).toBeInTheDocument();
  expect(screen.getByText("Running tasks")).toBeInTheDocument();
  expect(screen.getByText("No runs yet")).toBeInTheDocument();
  expect(screen.getByText("No projects")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Connect board" })).toBeDisabled();
});

test("Planner shows its placeholder", async () => {
  render(<AppShell />);
  await userEvent.click(screen.getByRole("button", { name: "Planner" }));
  expect(screen.getByText("Planner canvas comes later")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Planner" })).toHaveAttribute("aria-current", "page");
});

test("collapse toggle hides and restores the terminal region", async () => {
  render(<AppShell />);
  expect(screen.getByRole("region", { name: "Terminal" })).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Collapse terminal" }));
  expect(screen.queryByRole("region", { name: "Terminal" })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Expand terminal" }));
  expect(screen.getByRole("region", { name: "Terminal" })).toBeInTheDocument();
});

test("terminal panel opens Shell 1 once, + adds, close removes without reopening", async () => {
  render(<AppShell />);
  expect(screen.getByRole("tab", { name: "Shell 1" })).toHaveAttribute("aria-selected", "true");
  await userEvent.click(screen.getByRole("button", { name: "New shell" }));
  expect(screen.getByRole("tab", { name: "Shell 2" })).toHaveAttribute("aria-selected", "true");
  await userEvent.click(screen.getByRole("button", { name: "Close Shell 2" }));
  await userEvent.click(screen.getByRole("button", { name: "Close Shell 1" }));
  expect(screen.queryByRole("tab")).not.toBeInTheDocument();
});
