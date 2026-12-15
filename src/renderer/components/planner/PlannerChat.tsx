import { useEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronUp, Loader2, SendHorizontal, Sparkles, Square } from 'lucide-react'
import type { ChatMessage, Plan } from '../../../shared/types'
import { useAppStore } from '../../store'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import { StreamLine } from './StreamLine'

const PLAN_BLOCK = /```conduit-plan[\s\S]*?```/g

function MessageBubble({ message }: { message: ChatMessage }) {
  const hasPlan = message.role === 'assistant' && message.text.includes('```conduit-plan')
  const text = message.text.replace(PLAN_BLOCK, '').trim()
  return (
    <div className={cn('flex', message.role === 'user' ? 'justify-end' : 'justify-start')}>
      <div
        className={cn(
          'max-w-[85%] rounded-lg px-3 py-2 text-sm leading-relaxed whitespace-pre-wrap',
          message.role === 'user' && 'bg-chrome-active text-text-primary',
          message.role === 'assistant' && 'bg-surface text-text-primary',
          message.role === 'error' && 'bg-danger/10 text-danger'
        )}
      >
        {text || (hasPlan ? '' : '(empty reply)')}
        {hasPlan && (
          <div className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-success">
            <Sparkles className="size-3.5" /> Plan updated on the canvas
          </div>
        )}
      </div>
    </div>
  )
}

export function PlannerChat({ plan }: { plan: Plan }) {
  const stream = useAppStore((s) => s.plannerStream[plan.id])
  const setPlannerBusy = useAppStore((s) => s.setPlannerBusy)
  const busy = stream !== undefined
  const [draft, setDraft] = useState('')
  const [expanded, setExpanded] = useState(true)
  const scrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight })
  }, [plan.messages.length, stream?.length, expanded])

  const send = (generate: boolean) => {
    const text = draft.trim()
    if (busy || (!text && !generate)) return
    setDraft('')
    setExpanded(true)
    setPlannerBusy(plan.id, true)
    void window.conduit.planner.send(plan.id, text, generate)
  }

  const hasHistory = plan.messages.length > 0 || busy

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-center p-4">
      <div className="pointer-events-auto flex w-full max-w-3xl min-w-0 flex-col overflow-hidden rounded-xl border border-chrome-border bg-surface-muted/95 shadow-elevated backdrop-blur">
        {hasHistory && (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="flex items-center justify-between border-b border-border-subtle px-3 py-1.5 text-xs text-text-muted hover:text-text-secondary"
          >
            <span>
              {plan.messages.length} message{plan.messages.length === 1 ? '' : 's'}
              {busy && ' · thinking…'}
            </span>
            {expanded ? <ChevronDown className="size-3.5" /> : <ChevronUp className="size-3.5" />}
          </button>
        )}
        {hasHistory && expanded && (
          <div ref={scrollRef} className="flex max-h-[40vh] flex-col gap-2 overflow-y-auto p-3">
            {plan.messages.map((m) => (
              <MessageBubble key={m.id} message={m} />
            ))}
            {busy && (
              <div className="flex flex-col gap-1 rounded-lg bg-surface px-3 py-2">
                {stream.length === 0 && (
                  <p className="flex items-center gap-1.5 text-xs text-text-muted">
                    <Loader2 className="size-3 animate-spin" /> Starting planner…
                  </p>
                )}
                {stream.map((e, i) => (
                  <StreamLine key={i} event={e.type === 'text' ? { ...e, text: e.text.replace(PLAN_BLOCK, '[plan block]') } : e} />
                ))}
              </div>
            )}
          </div>
        )}
        <div className="flex flex-col gap-2 p-2">
          <Textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                send(false)
              }
            }}
            placeholder="Describe what you want to build, or ask the planner to refine the plan…"
            className="max-h-48 min-h-14 resize-none border-none bg-transparent shadow-none focus-visible:ring-0"
          />
          <div className="flex flex-wrap items-center justify-end gap-2">
            {busy ? (
              <Button size="sm" variant="outline" onClick={() => window.conduit.planner.cancel(plan.id)}>
                <Square className="size-3.5" /> Stop
              </Button>
            ) : (
              <>
                <Button size="sm" variant="outline" onClick={() => send(true)}>
                  <Sparkles className="size-3.5" /> Generate plan
                </Button>
                <Button size="sm" onClick={() => send(false)} disabled={!draft.trim()}>
                  <SendHorizontal className="size-3.5" /> Send
                </Button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
