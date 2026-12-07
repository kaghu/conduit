import { useRef } from 'react'
import { useAppStore, type ResizablePanel } from '../store'
import { cn } from '@/lib/utils'

const LIMITS: Record<ResizablePanel, { min: number; max: number }> = {
  sidebar: { min: 180, max: 480 },
  execution: { min: 260, max: 720 }
}
const KEY_STEP = 16

/**
 * Drag strip on the inner edge of a side panel (its direct, positioned parent).
 * Double-click restores the default width.
 */
export function ResizeHandle({ panel, edge }: { panel: ResizablePanel; edge: 'left' | 'right' }) {
  const setPanelWidth = useAppStore((s) => s.setPanelWidth)
  const drag = useRef<{ x: number; width: number } | null>(null)
  const { min, max } = LIMITS[panel]
  const direction = edge === 'right' ? 1 : -1

  const resize = (width: number) => setPanelWidth(panel, Math.round(Math.min(max, Math.max(min, width))))
  const currentWidth = (el: HTMLElement) => el.parentElement?.getBoundingClientRect().width ?? min

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={`Resize ${panel} panel`}
      title="Drag to resize, double-click to reset"
      tabIndex={0}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.currentTarget.setPointerCapture(e.pointerId)
        drag.current = { x: e.clientX, width: currentWidth(e.currentTarget) }
      }}
      onPointerMove={(e) => {
        if (drag.current) resize(drag.current.width + (e.clientX - drag.current.x) * direction)
      }}
      onLostPointerCapture={() => {
        drag.current = null
      }}
      onDoubleClick={() => setPanelWidth(panel, null)}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
        e.preventDefault()
        const delta = e.key === 'ArrowRight' ? KEY_STEP : -KEY_STEP
        resize(currentWidth(e.currentTarget) + delta * direction)
      }}
      className={cn(
        'titlebar-no-drag absolute inset-y-0 z-20 w-2 cursor-col-resize touch-none select-none outline-none',
        'after:absolute after:inset-y-0 after:left-1/2 after:w-0.5 after:-translate-x-1/2 after:transition-colors',
        'hover:after:bg-border-focus focus-visible:after:bg-border-focus active:after:bg-border-focus',
        edge === 'right' ? '-right-1' : '-left-1'
      )}
    />
  )
}
