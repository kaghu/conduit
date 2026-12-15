import { beforeEach, expect, test, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("@/lib/conduit", () => ({
  conduit: { ui: { set: vi.fn().mockResolvedValue(undefined) } },
}));

import { SidebarProvider } from "@/components/ui/sidebar";
import { useAccounts } from "@/store/accounts";
import { useLayout } from "@/store/layout";
import { LeftSidebar } from "./LeftSidebar";

const handlers = () => ({
  onSettingsClick: vi.fn(),
  onAddAccount: vi.fn(),
  onManageAccounts: vi.fn(),
});

function renderSidebar(h = handlers()) {
  render(
    <SidebarProvider>
      <LeftSidebar {...h} />
    </SidebarProvider>,
  );
  return h;
}

beforeEach(() => {
  useAccounts.setState({ accounts: [] });
  useLayout.getState().hydrate({
    leftWidth: 240,
    rightWidth: 320,
    terminalHeight: 280,
    terminalCollapsed: true,
    currentAccountId: null,
  });
  useLayout.setState({ menuItem: "issues" });
});

test("Terminal button toggles the terminal", async () => {
  renderSidebar();
  const button = screen.getByRole("button", { name: "Terminal" });
  expect(button).toHaveAttribute("aria-pressed", "false");
  await userEvent.click(button);
  expect(useLayout.getState().ui.terminalCollapsed).toBe(false);
  expect(button).toHaveAttribute("aria-pressed", "true");
  await userEvent.click(button);
  expect(useLayout.getState().ui.terminalCollapsed).toBe(true);
});

test("Settings button calls onSettingsClick", async () => {
  const h = renderSidebar();
  await userEvent.click(screen.getByRole("button", { name: "Settings" }));
  expect(h.onSettingsClick).toHaveBeenCalledTimes(1);
});

test("menu items switch the current page", async () => {
  renderSidebar();
  const nav = screen.getByRole("navigation", { name: "Main menu" });
  expect(nav).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Issues" })).toHaveAttribute("aria-current", "page");
  await userEvent.click(screen.getByRole("button", { name: "Planner" }));
  expect(useLayout.getState().menuItem).toBe("planner");
  expect(screen.getByRole("button", { name: "Planner" })).toHaveAttribute("aria-current", "page");
});

test("account menu sits left of the icon stack", () => {
  renderSidebar();
  const account = screen.getByRole("button", { name: "Account menu" });
  const terminal = screen.getByRole("button", { name: "Terminal" });
  expect(account.compareDocumentPosition(terminal) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});
