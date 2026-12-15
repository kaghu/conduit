import { useRef, type PointerEvent } from "react";
import { cn } from "@/lib/utils";

interface Props {
  orientation: "vertical" | "horizontal";
  /** Current size of the panel being resized, in px. */
  value: number;
  onChange: (px: number) => void;
  /** Dragging toward the positive axis shrinks the panel (right sidebar, terminal). */
  invert?: boolean;
  label: string;
  className?: string;
}

export function ResizeHandle({ orientation, value, onChange, invert, label, className }: Props) {
  const vertical = orientation === "vertical";
  const start = useRef<{ pos: number; value: number } | null>(null);

  const pos = (e: PointerEvent) => (vertical ? e.clientX : e.clientY);

  return (
    <div
      role="separator"
      aria-orientation={vertical ? "vertical" : "horizontal"}
      aria-label={label}
      className={cn(
        "absolute z-10 touch-none bg-transparent hover:bg-border-focus/40",
        vertical ? "inset-y-0 w-1 cursor-col-resize" : "inset-x-0 h-1 cursor-row-resize",
        className,
      )}
      onPointerDown={(e) => {
        if (e.button !== 0 || !e.isPrimary) return;
        start.current = { pos: pos(e), value };
        e.currentTarget.setPointerCapture?.(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (!start.current) return;
        const delta = pos(e) - start.current.pos;
        onChange(start.current.value + (invert ? -delta : delta));
      }}
      onPointerCancel={() => {
        start.current = null;
      }}
      onLostPointerCapture={() => {
        start.current = null;
      }}
      onPointerUp={(e) => {
        start.current = null;
        e.currentTarget.releasePointerCapture?.(e.pointerId);
      }}
    />
  );
}
