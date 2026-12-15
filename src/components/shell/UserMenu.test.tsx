import { beforeEach, expect, test, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("@/lib/conduit", () => ({
  conduit: { ui: { set: vi.fn().mockResolvedValue(undefined) } },
}));

import type { AccountView } from "@/lib/types";
import { useAccounts } from "@/store/accounts";
import { useLayout } from "@/store/layout";
import { UserMenu } from "./UserMenu";

const work: AccountView = {
  id: "a1",
  alias: "Work",
  color: "#ff8800",
  authMethod: "email",
  createdAt: "2026-12-15T00:00:00Z",
  authenticated: true,
  email: "w@x.com",
};
const personal: AccountView = { ...work, id: "a2", alias: "Personal", authenticated: false, email: null };

beforeEach(() => {
  useAccounts.setState({ accounts: [work, personal] });
  useLayout.getState().hydrate({
    leftWidth: 240,
    rightWidth: 320,
    terminalHeight: 280,
    terminalCollapsed: true,
    currentAccountId: null,
  });
});

const trigger = () => screen.getByRole("button", { name: /account menu/i });

test("shows the current account alias and email", () => {
  render(<UserMenu onAddAccount={vi.fn()} onManageAccounts={vi.fn()} />);
  expect(trigger()).toHaveTextContent("Work");
  expect(trigger()).toHaveTextContent("w@x.com");
});

test("switching accounts sets the current account", async () => {
  render(<UserMenu onAddAccount={vi.fn()} onManageAccounts={vi.fn()} />);
  await userEvent.click(trigger());
  await userEvent.click(await screen.findByRole("menuitem", { name: /Personal/ }));
  expect(useLayout.getState().ui.currentAccountId).toBe("a2");
  expect(trigger()).toHaveTextContent("Personal");
});

test("shows No account when there are none", () => {
  useAccounts.setState({ accounts: [] });
  render(<UserMenu onAddAccount={vi.fn()} onManageAccounts={vi.fn()} />);
  expect(trigger()).toHaveTextContent("No account");
});

test("Add account… and Manage accounts… call their handlers", async () => {
  const onAddAccount = vi.fn();
  const onManageAccounts = vi.fn();
  render(<UserMenu onAddAccount={onAddAccount} onManageAccounts={onManageAccounts} />);
  await userEvent.click(trigger());
  await userEvent.click(await screen.findByRole("menuitem", { name: "Add account…" }));
  expect(onAddAccount).toHaveBeenCalledTimes(1);
  await userEvent.click(trigger());
  await userEvent.click(await screen.findByRole("menuitem", { name: "Manage accounts…" }));
  expect(onManageAccounts).toHaveBeenCalledTimes(1);
});
