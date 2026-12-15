import { expect, test, vi } from "vitest";

vi.mock("@/lib/conduit", () => ({ conduit: {} }));

import type { AccountView } from "@/lib/types";
import { resolveCurrentAccount } from "./accounts";

const acct = (id: string, authenticated: boolean): AccountView => ({
  id,
  alias: id,
  color: "#123456",
  authMethod: "email",
  createdAt: "2026-12-15T00:00:00Z",
  authenticated,
  email: authenticated ? `${id}@x.com` : null,
});

const a1 = acct("a1", false);
const a2 = acct("a2", true);
const a3 = acct("a3", true);

test("returns the account whose id matches", () => {
  expect(resolveCurrentAccount([a1, a2, a3], "a3")).toBe(a3);
});

test("with no id, falls back to the first authenticated account", () => {
  expect(resolveCurrentAccount([a1, a2, a3], null)).toBe(a2);
});

test("with the id of a removed account, falls back to the first authenticated", () => {
  expect(resolveCurrentAccount([a1, a2, a3], "gone")).toBe(a2);
});

test("with none authenticated, falls back to the first account", () => {
  expect(resolveCurrentAccount([a1], null)).toBe(a1);
});

test("with no accounts, returns null", () => {
  expect(resolveCurrentAccount([], "a1")).toBeNull();
});
