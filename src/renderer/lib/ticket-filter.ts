import type { Phase, Plan, Ticket } from '../../shared/types'
import type { TicketStatus } from '../../shared/ticket-status'

export {
  TICKET_STATUS_LABELS,
  TICKET_STATUS_ORDER,
  ticketStatuses,
  type TicketStatus
} from '../../shared/ticket-status'

export interface TicketFilter {
  /** Show tickets whose status is done. */
  showFinished: boolean
  /** Only show tickets with this status; null shows every status. */
  status: TicketStatus | null
  query: string
}

export const DEFAULT_TICKET_FILTER: TicketFilter = { showFinished: true, status: null, query: '' }

function matchesQuery(ticket: Ticket, query: string): boolean {
  const haystack = [ticket.title, ticket.description, ...(ticket.acceptance ?? []), ...(ticket.files ?? [])]
  return haystack.some((text) => text.toLowerCase().includes(query))
}

export function isFilterActive(filter: TicketFilter): boolean {
  return !filter.showFinished || filter.status !== null || filter.query.trim() !== ''
}

export interface FilteredPlan {
  /** Phases that still have visible tickets, each with its index in the full plan. */
  phases: { phase: Phase; index: number }[]
  visible: number
  total: number
}

export function filterPlan(plan: Plan, statuses: Map<string, TicketStatus>, filter: TicketFilter): FilteredPlan {
  const query = filter.query.trim().toLowerCase()
  const phases: FilteredPlan['phases'] = []
  let visible = 0
  let total = 0
  plan.phases.forEach((phase, index) => {
    total += phase.tickets.length
    const tickets = phase.tickets.filter((ticket) => {
      const status = statuses.get(ticket.id) ?? 'todo'
      // Picking "Done" in the filter shows done tickets even with the toggle off.
      if (status === 'done' && !filter.showFinished && filter.status !== 'done') return false
      if (filter.status && status !== filter.status) return false
      return !query || matchesQuery(ticket, query)
    })
    visible += tickets.length
    // Without a filter, keep empty phases so the plan's shape stays visible.
    if (tickets.length > 0 || !isFilterActive(filter)) phases.push({ phase: { ...phase, tickets }, index })
  })
  return { phases, visible, total }
}
