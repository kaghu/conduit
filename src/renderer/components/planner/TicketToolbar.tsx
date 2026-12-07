import { useMemo } from 'react'
import { ChevronDown, Eye, EyeOff, Search, X } from 'lucide-react'
import type { Plan } from '../../../shared/types'
import { useAppStore } from '../../store'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import {
  TICKET_STATUS_LABELS,
  TICKET_STATUS_ORDER,
  filterPlan,
  isFilterActive,
  ticketStatuses,
  type TicketStatus
} from '@/lib/ticket-filter'

const ALL = 'all'

/** Search, status filter and finished-tickets toggle above the plan canvas. */
export function TicketToolbar({ plan }: { plan: Plan }) {
  const filter = useAppStore((s) => s.ticketFilter)
  const setFilter = useAppStore((s) => s.setTicketFilter)
  const statuses = useMemo(() => ticketStatuses(plan), [plan.run.items])
  const { visible, total } = useMemo(() => filterPlan(plan, statuses, filter), [plan.phases, statuses, filter])
  const finished = useMemo(() => [...statuses.values()].filter((s) => s === 'done').length, [statuses])

  if (plan.phases.length === 0) return null

  return (
    <div className="flex h-10 shrink-0 items-center gap-2 border-b border-chrome-border bg-chrome px-3">
      <div className="relative w-64">
        <Search className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-text-muted" />
        <Input
          value={filter.query}
          onChange={(e) => setFilter({ query: e.target.value })}
          onKeyDown={(e) => e.key === 'Escape' && setFilter({ query: '' })}
          placeholder="Search tickets"
          className="h-7 pr-7 pl-7 text-xs"
        />
        {filter.query && (
          <button
            type="button"
            title="Clear search"
            onClick={() => setFilter({ query: '' })}
            className="absolute top-1/2 right-1.5 -translate-y-1/2 text-text-muted hover:text-text-primary"
          >
            <X className="size-3.5" />
          </button>
        )}
      </div>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="xs" variant="outline" className="text-text-secondary">
            {filter.status ? TICKET_STATUS_LABELS[filter.status] : 'All statuses'} <ChevronDown />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuRadioGroup
            value={filter.status ?? ALL}
            onValueChange={(v) => setFilter({ status: v === ALL ? null : (v as TicketStatus) })}
          >
            <DropdownMenuRadioItem value={ALL}>All statuses</DropdownMenuRadioItem>
            <DropdownMenuSeparator />
            {TICKET_STATUS_ORDER.map((s) => (
              <DropdownMenuRadioItem key={s} value={s}>
                {TICKET_STATUS_LABELS[s]}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>

      <Button
        size="xs"
        variant={filter.showFinished ? 'secondary' : 'ghost'}
        aria-pressed={filter.showFinished}
        title={filter.showFinished ? 'Hide finished tickets' : 'Show finished tickets'}
        className="text-text-secondary"
        onClick={() => setFilter({ showFinished: !filter.showFinished })}
      >
        {filter.showFinished ? <Eye /> : <EyeOff />} Finished ({finished})
      </Button>

      <div className="ml-auto flex items-center gap-2 text-xs text-text-muted">
        {isFilterActive(filter) && (
          <>
            <span>
              {visible} of {total} tickets
            </span>
            <Button
              size="xs"
              variant="ghost"
              className="text-text-secondary"
              onClick={() => setFilter({ showFinished: true, status: null, query: '' })}
            >
              Reset
            </Button>
          </>
        )}
      </div>
    </div>
  )
}
