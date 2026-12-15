import { beforeEach, expect, test, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AccountView } from "@/lib/types";

vi.mock("@/lib/conduit", () => ({
  conduit: {
    accounts: {
      list: vi.fn(),
      create: vi.fn(),
      remove: vi.fn(),
      login: vi.fn(),
      onAuthenticated: vi.fn(),
    },
    terminal: {
      open: vi.fn(),
      close: vi.fn().mockResolvedValue(undefined),
      resize: vi.fn().mockResolvedValue(undefined),
    },
    ui: { set: vi.fn().mockResolvedValue(undefined) },
  },
}));

import { conduit } from "@/lib/conduit";
import { handleAuthenticated, useAccounts } from "@/store/accounts";
import { useTerminals } from "@/store/terminals";
import { SettingsDialog } from "./SettingsDialog";
import { PRESET_COLORS } from "@/components/accounts/AddAccountForm";

const acct = (over: Partial<AccountView>): AccountView => ({
  id: "id-1",
  alias: "Personal",
  color: "#3b82f6",
  authMethod: "email",
  createdAt: "2026-01-01T00:00:00Z",
  authenticated: true,
  email: "a@b.c",
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  useTerminals.setState({ tabs: [], activeId: null });
  const initial = [acct({}), acct({ id: "id-2", alias: "Work", authenticated: false, email: null })];
  useAccounts.setState({ accounts: initial });
  vi.mocked(conduit.accounts.list).mockResolvedValue(initial);
});

test("opening the dialog reloads accounts", async () => {
  renderDialog();
  await vi.waitFor(() => expect(conduit.accounts.list).toHaveBeenCalledTimes(1));
});

test("Log in is disabled while that account's login tab is open, enabled once it is closed", async () => {
  vi.mocked(conduit.accounts.login).mockResolvedValue("term-5");
  renderDialog();
  await userEvent.click(screen.getByRole("button", { name: "Log in" }));
  const tab = useTerminals.getState().tabs.find((t) => t.kind === "login")!;
  expect(screen.getByRole("button", { name: "Log in" })).toBeDisabled();
  act(() => useTerminals.getState().close(tab.id));
  expect(screen.getByRole("button", { name: "Log in" })).toBeEnabled();
});

const renderDialog = () => render(<SettingsDialog open onOpenChange={() => {}} />);

test("shows status per account and Log in only when logged out", () => {
  renderDialog();
  expect(screen.getByText("Logged in · a@b.c")).toBeInTheDocument();
  expect(screen.getByText("Not logged in")).toBeInTheDocument();
  expect(screen.getAllByRole("button", { name: "Log in" })).toHaveLength(1);
});

test("submitting the form creates the account with the first preset", async () => {
  vi.mocked(conduit.accounts.create).mockResolvedValue(
    acct({ id: "id-3", alias: "Work2", authenticated: false, email: null }),
  );
  vi.mocked(conduit.accounts.login).mockResolvedValue("term-1");
  renderDialog();
  await userEvent.type(screen.getByLabelText("Alias"), "Work");
  await userEvent.click(screen.getByRole("button", { name: "Add account" }));
  expect(conduit.accounts.create).toHaveBeenCalledWith("Work", PRESET_COLORS[0], "email");
});

test("empty alias shows an error and does not create", async () => {
  renderDialog();
  await userEvent.click(screen.getByRole("button", { name: "Add account" }));
  expect(screen.getByText("Alias is required")).toBeInTheDocument();
  expect(conduit.accounts.create).not.toHaveBeenCalled();
});

test("a failing login shows the error and leaves no login tab", async () => {
  vi.mocked(conduit.accounts.login).mockRejectedValue(new Error("Claude CLI not found"));
  renderDialog();
  await userEvent.click(screen.getByRole("button", { name: "Log in" }));
  expect(await screen.findByText("Claude CLI not found")).toBeInTheDocument();
  expect(useTerminals.getState().tabs.some((t) => t.kind === "login")).toBe(false);
});

test("confirming Remove removes the account row", async () => {
  vi.mocked(conduit.accounts.remove).mockResolvedValue(undefined);
  renderDialog();
  await userEvent.click(screen.getAllByRole("button", { name: "Remove" })[1]);
  expect(
    screen.getByText(
      "Removes Work from Conduit. Its Claude login folder is kept, so the Electron app still has it.",
    ),
  ).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Confirm remove" }));
  expect(conduit.accounts.remove).toHaveBeenCalledWith("id-2");
  await vi.waitFor(() => expect(screen.queryByText("Work")).not.toBeInTheDocument());
});

test("successful login adds an external login tab; open replays the log; auth marks it", async () => {
  vi.mocked(conduit.accounts.login).mockImplementation(async (_id, _c, _r, onEvent) => {
    onEvent({ kind: "data", data: "one" });
    onEvent({ kind: "data", data: "two" });
    return "term-9";
  });
  const onOpenChange = vi.fn();
  render(<SettingsDialog open onOpenChange={onOpenChange} />);
  await userEvent.click(screen.getByRole("button", { name: "Log in" }));
  await vi.waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));

  const tab = useTerminals.getState().tabs.find((t) => t.kind === "login")!;
  expect(tab.title).toBe("Login: Work");
  expect(tab.external).toBe(true);

  const first = vi.fn();
  expect(await tab.open!(100, 30, first)).toBe("term-9");
  expect(first.mock.calls.map((c) => c[0].data)).toEqual(["one", "two"]);
  const second = vi.fn();
  await tab.open!(120, 40, second);
  expect(second.mock.calls.map((c) => c[0].data)).toEqual(["one", "two"]);
  expect(conduit.terminal.resize).toHaveBeenLastCalledWith("term-9", 120, 40);

  // Later events go only to the latest listener.
  const onEvent = vi.mocked(conduit.accounts.login).mock.calls[0][3];
  onEvent({ kind: "data", data: "three" });
  expect(first).toHaveBeenCalledTimes(2);
  expect(second).toHaveBeenCalledTimes(3);

  handleAuthenticated(acct({ id: "id-2", alias: "Work", authenticated: true, email: "w@x.y" }));
  expect(useTerminals.getState().tabs.find((t) => t.kind === "login")!.title).toBe("Login: Work ✓");
});

test("shows the Accounts section", () => {
  render(<SettingsDialog open onOpenChange={() => {}} />);
  expect(screen.getByRole("heading", { name: "Settings" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "Accounts" })).toBeInTheDocument();
});

test("focusAddAccount focuses the alias field", () => {
  render(<SettingsDialog open onOpenChange={() => {}} focusAddAccount />);
  expect(screen.getByLabelText("Alias")).toHaveFocus();
});
