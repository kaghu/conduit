import { Wrench, CircleAlert, CircleCheck, Info } from 'lucide-react'
import type { StreamEvent } from '../../../shared/types'
import { cn } from '@/lib/utils'

/** One rendered line of a Claude stream (planner turn or run log). */
export function StreamLine({ event }: { event: StreamEvent }) {
  switch (event.type) {
    case 'text':
      return <p className="whitespace-pre-wrap text-sm leading-relaxed text-text-primary">{event.text}</p>
    case 'tool':
      return (
        <p className="flex items-start gap-1.5 font-mono text-xs text-text-muted">
          <Wrench className="mt-0.5 size-3 shrink-0" />
          <span className="font-semibold text-text-secondary">{event.name}</span>
          <span className="truncate">{event.summary}</span>
        </p>
      )
    case 'tool-result':
      return (
        <p className={cn('truncate pl-4.5 font-mono text-xs', event.isError ? 'text-danger' : 'text-text-faint')}>
          ↳ {event.summary || '(no output)'}
        </p>
      )
    case 'system':
      return (
        <p className="flex items-center gap-1.5 text-xs text-text-muted">
          <Info className="size-3" />
          {event.text}
        </p>
      )
    case 'result':
      return (
        <p className={cn('flex items-center gap-1.5 text-xs font-medium', event.isError ? 'text-danger' : 'text-success')}>
          {event.isError ? <CircleAlert className="size-3.5" /> : <CircleCheck className="size-3.5" />}
          {event.isError ? `Failed: ${event.text}` : 'Finished'}
          {event.costUsd !== undefined && <span className="text-text-muted">· ${event.costUsd.toFixed(3)}</span>}
        </p>
      )
    case 'stderr':
      return <p className="whitespace-pre-wrap font-mono text-xs text-warning">{event.text}</p>
  }
}
