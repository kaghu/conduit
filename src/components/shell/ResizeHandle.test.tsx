import { expect, test, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ResizeHandle } from "./ResizeHandle";

function setup(props: { invert?: boolean; orientation?: "vertical" | "horizontal" } = {}) {
  const onChange = vi.fn();
  render(
    <ResizeHandle orientation="vertical" label="h" value={200} onChange={onChange} {...props} />,
  );
  const el = screen.getByRole("separator", { name: "h" });
  el.setPointerCapture = vi.fn();
  el.releasePointerCapture = vi.fn();
  return { el, onChange };
}

const down = { button: 0, isPrimary: true, pointerId: 1, clientX: 100, clientY: 100 };

test("drag delta changes the size", () => {
  const { el, onChange } = setup();
  fireEvent.pointerDown(el, down);
  fireEvent.pointerMove(el, { ...down, clientX: 130 });
  expect(onChange).toHaveBeenLastCalledWith(230);
  fireEvent.pointerUp(el, down);
  fireEvent.pointerMove(el, { ...down, clientX: 150 });
  expect(onChange).toHaveBeenCalledTimes(1);
});

test("invert reverses direction", () => {
  const { el, onChange } = setup({ invert: true });
  fireEvent.pointerDown(el, down);
  fireEvent.pointerMove(el, { ...down, clientX: 130 });
  expect(onChange).toHaveBeenLastCalledWith(170);
});

test("horizontal handle uses the Y axis", () => {
  const { el, onChange } = setup({ orientation: "horizontal" });
  fireEvent.pointerDown(el, down);
  fireEvent.pointerMove(el, { ...down, clientY: 90 });
  expect(onChange).toHaveBeenLastCalledWith(190);
});

test("pointercancel ends the drag", () => {
  const { el, onChange } = setup();
  fireEvent.pointerDown(el, down);
  fireEvent.pointerCancel(el, down);
  fireEvent.pointerMove(el, { ...down, clientX: 160 });
  expect(onChange).not.toHaveBeenCalled();
});

test("non-primary button does not start a drag", () => {
  const { el, onChange } = setup();
  fireEvent.pointerDown(el, { ...down, button: 2 });
  fireEvent.pointerMove(el, { ...down, clientX: 160 });
  expect(onChange).not.toHaveBeenCalled();
});
