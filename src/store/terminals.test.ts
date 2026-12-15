import { beforeEach, expect, test, vi } from "vitest";

vi.mock("@/lib/conduit", () => ({
  conduit: {
    terminal: {
      open: vi.fn(),
      write: vi.fn(),
      resize: vi.fn(),
      close: vi.fn().mockResolvedValue(undefined),
    },
  },
}));

import { conduit } from "@/lib/conduit";
import { useTerminals, resetShellCounter } from "./terminals";

beforeEach(() => {
  useTerminals.setState({ tabs: [], activeId: null });
  resetShellCounter();
  vi.clearAllMocks();
});

const titles = () => useTerminals.getState().tabs.map((t) => t.title);

test("two adds give Shell 1 and Shell 2, second active", () => {
  const a = useTerminals.getState().add({ kind: "shell" });
  const b = useTerminals.getState().add({ kind: "shell" });
  expect(titles()).toEqual(["Shell 1", "Shell 2"]);
  expect(useTerminals.getState().activeId).toBe(b);
  expect(a).not.toBe(b);
});

test("close of active middle tab activates right neighbor and closes backend terminal", () => {
  const { add, setActive, setTerminalId } = useTerminals.getState();
  const a = add({ kind: "shell" });
  const b = add({ kind: "shell" });
  const c = add({ kind: "shell" });
  setTerminalId(b, "backend-b");
  setActive(b);
  useTerminals.getState().close(b);
  expect(conduit.terminal.close).toHaveBeenCalledWith("backend-b");
  expect(useTerminals.getState().activeId).toBe(c);
  expect(useTerminals.getState().tabs.map((t) => t.id)).toEqual([a, c]);
});

test("closing the rightmost active tab activates the left one", () => {
  const { add } = useTerminals.getState();
  const a = add({ kind: "shell" });
  const b = add({ kind: "shell" });
  useTerminals.getState().close(b);
  expect(useTerminals.getState().activeId).toBe(a);
});

test("closing the last tab gives null activeId; tab without backend id skips close", () => {
  const a = useTerminals.getState().add({ kind: "shell" });
  useTerminals.getState().close(a);
  expect(useTerminals.getState().activeId).toBeNull();
  expect(conduit.terminal.close).not.toHaveBeenCalled();
});

test("closing Shell 2 then adding gives Shell 3", () => {
  const { add } = useTerminals.getState();
  add({ kind: "shell" });
  const b = add({ kind: "shell" });
  useTerminals.getState().close(b);
  useTerminals.getState().add({ kind: "shell" });
  expect(titles()).toEqual(["Shell 1", "Shell 3"]);
});

test("login tab keeps explicit title and open, and markExited flags it", () => {
  const open = vi.fn();
  const id = useTerminals.getState().add({ kind: "login", title: "Login: a", open });
  const tab = useTerminals.getState().tabs[0];
  expect(tab.title).toBe("Login: a");
  expect(tab.open).toBe(open);
  useTerminals.getState().markExited(id);
  expect(useTerminals.getState().tabs[0].exited).toBe(true);
});
