import { expect, test, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("@/lib/conduit", () => ({
  conduit: {
    ui: { set: vi.fn().mockResolvedValue(undefined) },
    accounts: { list: vi.fn().mockResolvedValue([]) },
    terminal: { open: vi.fn(), close: vi.fn().mockResolvedValue(undefined) },
  },
}));

vi.mock("@/hooks/useTerminal", () => ({ useTerminal: () => ({ current: null }) }));

import App from "./App";

test("renders the layout shell", () => {
  render(<App />);
  expect(screen.getByRole("button", { name: "Settings" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Accounts" })).not.toBeInTheDocument();
  expect(screen.getByRole("navigation", { name: "Main menu" })).toBeInTheDocument();
});

test("Settings button opens the Settings dialog", async () => {
  render(<App />);
  await userEvent.click(screen.getByRole("button", { name: "Settings" }));
  expect(await screen.findByRole("dialog", { name: "Settings" })).toBeInTheDocument();
});
