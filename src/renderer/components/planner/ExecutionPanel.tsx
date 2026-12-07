import { Fragment, useEffect, useRef, useState } from 'react'
import {
  CircleCheck,
  CircleDashed,
  CircleSlash,
  CircleX,
  GripVertical,
  ListChecks,
  Loader2,
  Play,
  Plus,
  RotateCcw,
  ScrollText,
  Square,
  SquareTerminal,
  Trash2
} from 'lucide-react'
import type { ExecItem, ExecStatus, InstructionKind, Plan, StreamEvent } from '../../../shared/types'
import { useAppStore } from '../../store'
import { ResizeHandle } from '@/components/ResizeHandle'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import {
  INSTRUCTION_LABELS,
  addInstructionToStack,
  findTicket,
  moveStackItem,
  openSessionInTerminal,
  removeStackItem,
  updateStackItem
} from '@/lib/planner'
import { StreamLine } from './StreamLine'

const STATUS: Record<ExecStatus, { icon: React.ReactNode; label: string; className: string }> = {
  queued: { icon: <CircleDashed className="size-3.5" />, label: 'Queued', className: 'text-text-muted' },
  running: { icon: <Loader2 className="size-3.5 animate-spin" />, label: 'Running', className: 'text-text-primary' },
  done: { icon: <CircleCheck className="size-3.5" />, label: 'Done', className: 'text-success' },
  failed: { icon: <CircleX className="size-3.5" />, label: 'Failed', className: 'text-danger' },
  cancelled: { icon: <CircleSlash className="size-3.5" />, label: 'Cancelled', className: 'text-text-muted' }
}

const INSTRUCTION_ORDER: InstructionKind[] = ['review', 'security', 'test', 'compact', 'clear', 'custom']

function itemTitle(plan: Plan, item: ExecItem): string {
  if (item.kind === 'ticket') return findTicket(plan, item.ticketId)?.title ?? 'Missing ticket'
  return INSTRUCTION_LABELS[item.instruction ?? 'custom']
}

function LogDialog({ plan, item, onClose }: { plan: Plan; item: ExecItem | null; onClose: () => void }) {
  const [diskLog, setDiskLog] = useState<StreamEvent[]>([])
  const liveStart = useRef(0)
  const live = useAppStore((s) => (item ? s.itemStream[item.id] : undefined)) ?? []
  const scrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!item) return
    liveStart.current = useAppStore.getState().itemStream[item.id]?.length ?? 0
    setDiskLog([])
    window.conduit.run.log(plan.id, item.id).then(setDiskLog)
  }, [item?.id, plan.id])

  const events = [...diskLog, ...live.slice(liveStart.current)]

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight })
  }, [events.length])

  return (
    <Dialog open={!!item} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[80vh] flex-col sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{item ? itemTitle(plan, item) : ''}</DialogTitle>
          <DialogDescription>
            {item ? STATUS[item.status].label : ''}
            {item?.sessionId ? ` · session ${item.sessionId.slice(0, 8)}` : ''}
          </DialogDescription>
        </DialogHeader>
        <div ref={scrollRef} className="flex min-h-40 flex-col gap-1.5 overflow-y-auto rounded-md bg-surface-muted p-3">
          {events.length === 0 && <p className="text-xs text-text-muted">No output yet.</p>}
          {events.map((e, i) => (
            <StreamLine key={i} event={e} />
          ))}
          {item?.error && item.status === 'failed' && (
            <p className="text-xs text-danger">{item.error}</p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}

function ExecCard({
  plan,
  item,
  index,
  locked,
  onShowLog,
  dragIndex
}: {
  plan: Plan
  item: ExecItem
  index: number
  locked: boolean
  onShowLog: () => void
  dragIndex: React.MutableRefObject<string | null>
}) {
  const [editing, setEditing] = useState(item.instruction === 'custom' && !item.extraPrompt)
  const [extra, setExtra] = useState(item.extraPrompt ?? '')
  const status = STATUS[item.status]
  const lastLine = useAppStore((s) => {
    const stream = s.itemStream[item.id]
    const last = stream?.[stream.length - 1]
    return last && (last.type === 'text' || last.type === 'tool') ? last : undefined
  })
  const title = itemTitle(plan, item)
  const isClear = item.instruction === 'clear'

  return (
    <div
      draggable={!locked}
      onDragStart={(e) => {
        dragIndex.current = item.id
        e.dataTransfer.effectAllowed = 'move'
      }}
      onDragOver={(e) => {
        if (!locked && dragIndex.current) e.preventDefault()
      }}
      onDrop={(e) => {
        e.preventDefault()
        if (dragIndex.current && dragIndex.current !== item.id) void moveStackItem(dragIndex.current, index)
        dragIndex.current = null
      }}
      className={cn(
        'group rounded-lg border bg-surface p-2.5 shadow-xs',
        item.status === 'running' ? 'border-border-focus' : 'border-border-subtle',
        item.kind === 'instruction' && 'bg-surface-muted'
      )}
    >
      <div className="flex items-start gap-1.5">
        <GripVertical
          className={cn('mt-0.5 size-3.5 shrink-0 text-text-faint', locked ? 'opacity-0' : 'cursor-grab')}
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-text-muted">
              {item.kind === 'ticket' ? 'Ticket' : 'Step'}
            </span>
            <span className={cn('ml-auto flex items-center gap-1 text-xs', status.className)}>
              {status.icon}
              {status.label}
            </span>
          </div>
          <p className="mt-0.5 line-clamp-2 text-sm font-medium text-text-primary" title={title}>
            {title}
          </p>
          {item.extraPrompt && !editing && (
            <p className="mt-0.5 line-clamp-2 text-xs text-text-muted">+ {item.extraPrompt}</p>
          )}
          {item.status === 'running' && lastLine && (
            <p className="mt-1 truncate font-mono text-[11px] text-text-muted">
              {lastLine.type === 'tool' ? `${lastLine.name} ${lastLine.summary}` : lastLine.text}
            </p>
          )}
          {item.status === 'failed' && item.error && (
            <p className="mt-1 line-clamp-2 text-xs text-danger">{item.error}</p>
          )}
        </div>
      </div>

      {editing && (
        <div className="mt-2 flex flex-col gap-1.5">
          <Textarea
            autoFocus
            value={extra}
            onChange={(e) => setExtra(e.target.value)}
            placeholder={item.instruction === 'custom' ? 'Prompt to run' : 'Additional instructions'}
            className="min-h-14 text-xs"
          />
          <div className="flex justify-end gap-1.5">
            <Button size="xs" variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
            <Button
              size="xs"
              onClick={() => {
                void updateStackItem(item.id, { extraPrompt: extra.trim() || undefined })
                setEditing(false)
              }}
            >
              Save
            </Button>
          </div>
        </div>
      )}

      {!editing && (
        <div className="mt-2 flex items-center gap-1 pl-5">
          {!isClear && (
            <Button size="xs" variant="outline" onClick={onShowLog}>
              <ScrollText /> Log
            </Button>
          )}
          {!isClear && (
            <Button
              size="xs"
              variant="outline"
              disabled={!item.sessionId || item.status === 'running'}
              title={item.sessionId ? 'Open this session in a terminal' : 'Available after the step runs'}
              onClick={() => item.sessionId && openSessionInTerminal(plan, item.sessionId, title)}
            >
              <SquareTerminal /> Terminal
            </Button>
          )}
          <div className="ml-auto flex items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
            {!locked && !isClear && item.instruction !== 'compact' && (
              <Button size="xs" variant="ghost" onClick={() => setEditing(true)}>
                Edit
              </Button>
            )}
            {!locked && item.status !== 'queued' && (
              <Button
                size="icon-xs"
                variant="ghost"
                title="Queue again"
                onClick={() => updateStackItem(item.id, { status: 'queued', error: undefined })}
              >
                <RotateCcw />
              </Button>
            )}
            {!locked && (
              <Button size="icon-xs" variant="ghost" title="Remove" onClick={() => removeStackItem(item.id)}>
                <Trash2 />
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

export function ExecutionPanel({ plan }: { plan: Plan }) {
  const [logItemId, setLogItemId] = useState<string | null>(null)
  const dragIndex = useRef<string | null>(null)
  const running = plan.run.status === 'running'
  const items = plan.run.items
  const queued = items.filter((i) => i.status === 'queued').length
  const logItem = items.find((i) => i.id === logItemId) ?? null

  return (
    <aside className="relative flex w-(--ds-execution-width) shrink-0 flex-col border-l border-chrome-border bg-chrome">
      <ResizeHandle panel="execution" edge="left" />
      <div className="flex items-center gap-2 border-b border-chrome-border px-3 py-2">
        <ListChecks className="size-4 text-text-muted" />
        <span className="text-sm font-semibold text-text-primary">Execution</span>
        <span className="text-xs text-text-muted">
          {queued}/{items.length} queued
        </span>
        <div className="ml-auto">
          {running ? (
            <Button size="sm" variant="outline" onClick={() => window.conduit.run.stop(plan.id)}>
              <Square className="size-3.5" /> Stop
            </Button>
          ) : (
            <Button size="sm" disabled={queued === 0} onClick={() => window.conduit.run.start(plan.id)}>
              <Play className="size-3.5" /> Run
            </Button>
          )}
        </div>
      </div>

      <div
        className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-3"
        onDragOver={(e) => {
          if (!running && dragIndex.current) e.preventDefault()
        }}
        onDrop={(e) => {
          // Dropped below the last card → move to end.
          if (e.target !== e.currentTarget || !dragIndex.current) return
          void moveStackItem(dragIndex.current, items.length)
          dragIndex.current = null
        }}
      >
        {items.length === 0 && (
          <p className="px-2 py-6 text-center text-xs text-text-muted">
            Add tickets from the canvas, then add steps like review or clear between them. Items run
            top to bottom; each continues the previous session until a “Clear context” step.
          </p>
        )}
        {items.map((item, index) => (
          <ExecCard
            key={item.id}
            plan={plan}
            item={item}
            index={index}
            locked={running}
            dragIndex={dragIndex}
            onShowLog={() => setLogItemId(item.id)}
          />
        ))}

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="sm" variant="ghost" disabled={running} className="self-start text-text-secondary">
              <Plus className="size-3.5" /> Add step
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            {INSTRUCTION_ORDER.map((kind) => (
              <Fragment key={kind}>
                {kind === 'compact' && <DropdownMenuSeparator />}
                <DropdownMenuItem onSelect={() => addInstructionToStack(kind)}>
                  {INSTRUCTION_LABELS[kind]}
                </DropdownMenuItem>
              </Fragment>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <LogDialog plan={plan} item={logItem} onClose={() => setLogItemId(null)} />
    </aside>
  )
}
