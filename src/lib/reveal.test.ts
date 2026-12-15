import { afterEach, expect, test, vi } from "vitest";

vi.mock("@/lib/conduit", () => ({
  conduit: { app: { showWindow: vi.fn().mockResolvedValue(undefined) } },
}));

import { conduit } from "@/lib/conduit";
import { revealWindow } from "@/lib/reveal";

afterEach(() => vi.unstubAllGlobals());

test("revealWindow shows the window on the next frame", () => {
  let frame: FrameRequestCallback | undefined;
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    frame = cb;
    return 1;
  });
  revealWindow();
  expect(conduit.app.showWindow).not.toHaveBeenCalled();
  frame?.(0);
  expect(conduit.app.showWindow).toHaveBeenCalledTimes(1);
});

test("revealWindow still shows the window when no frame arrives (hidden pages may not paint)", () => {
  vi.useFakeTimers();
  vi.mocked(conduit.app.showWindow).mockClear();
  vi.stubGlobal("requestAnimationFrame", () => 1);
  revealWindow();
  vi.advanceTimersByTime(100);
  expect(conduit.app.showWindow).toHaveBeenCalledTimes(1);
  vi.useRealTimers();
});

test("revealWindow shows the window only once when both the frame and the timeout fire", () => {
  vi.useFakeTimers();
  vi.mocked(conduit.app.showWindow).mockClear();
  let frame: FrameRequestCallback | undefined;
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    frame = cb;
    return 1;
  });
  revealWindow();
  frame?.(0);
  vi.advanceTimersByTime(100);
  expect(conduit.app.showWindow).toHaveBeenCalledTimes(1);
  vi.useRealTimers();
});
