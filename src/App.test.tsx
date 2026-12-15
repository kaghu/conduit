import { expect, test, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("@/lib/conduit", () => ({
  conduit: {
    ui: { set: vi.fn().mockResolvedValue(undefined) },
    terminal: { open: vi.fn(), close: vi.fn().mockResolvedValue(undefined) },
  },
}));

vi.mock("@/hooks/useTerminal", () => ({ useTerminal: () => ({ current: null }) }));

import App from "./App";

test("renders the layout shell", () => {
  render(<App />);
  expect(screen.getByRole("button", { name: "Accounts" })).toBeInTheDocument();
  expect(screen.getByRole("navigation", { name: "Main menu" })).toBeInTheDocument();
});
