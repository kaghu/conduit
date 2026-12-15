import type { Phase, Plan, Ticket } from './types'

// A ticket has no status of its own: it comes from the execution-stack items
// that run it. A ticket that was never stacked (or whose runs were cancelled)
// is still to do.

export type TicketStatus = 'todo' | 'queued' | 'running' | 'done' | 'failed'

export const TICKET_STATUS_LABELS: Record<TicketStatus, string> = {
  todo: 'To do',
  queued: 'Queued',
  running: 'Running',
  done: 'Done',
  failed: 'Failed'
}

export const TICKET_STATUS_ORDER: TicketStatus[] = ['todo', 'queued', 'running', 'done', 'failed']

export function ticketStatuses(plan: Plan): Map<string, TicketStatus> {
  const seen = new Map<string, Set<string>>()
  for (const item of plan.run.items) {
    if (!item.ticketId) continue
    let set = seen.get(item.ticketId)
    if (!set) seen.set(item.ticketId, (set = new Set()))
    set.add(item.status)
  }
  const result = new Map<string, TicketStatus>()
  for (const [id, set] of seen) {
    // Live work wins over history: a done ticket queued again is queued.
    const status: TicketStatus = set.has('running')
      ? 'running'
      : set.has('queued')
        ? 'queued'
        : set.has('done')
          ? 'done'
          : set.has('failed')
            ? 'failed'
            : 'todo'
    result.set(id, status)
  }
  return result
}

/** Tickets that have been stacked at least once, with their status. These must never leave the plan. */
export function startedTickets(plan: Plan): { ticket: Ticket; phase: Phase; status: TicketStatus }[] {
  const statuses = ticketStatuses(plan)
  const result: { ticket: Ticket; phase: Phase; status: TicketStatus }[] = []
  for (const phase of plan.phases) {
    for (const ticket of phase.tickets) {
      const status = statuses.get(ticket.id)
      if (status) result.push({ ticket, phase, status })
    }
  }
  return result
}

/**
 * Puts back every started ticket that a regenerated plan left out, so a plan
 * only ever marks work done and never forgets it. A dropped ticket returns to
 * its old phase when that phase still exists (by id, then by title); otherwise
 * its old phase is restored at its old position.
 */
export function keepStartedTickets(before: Plan, phases: Phase[]): Phase[] {
  const present = new Set(phases.flatMap((ph) => ph.tickets.map((t) => t.id)))
  const missing = startedTickets(before).filter(({ ticket }) => !present.has(ticket.id))
  if (missing.length === 0) return phases

  const result = phases.map((ph) => ({ ...ph, tickets: [...ph.tickets] }))
  const restored = new Map<string, Phase>()
  for (const { ticket, phase } of missing) {
    const target =
      result.find((ph) => ph.id === phase.id) ??
      result.find((ph) => ph.title.trim().toLowerCase() === phase.title.trim().toLowerCase()) ??
      restored.get(phase.id)
    if (target) {
      // Started work goes first, in its original order.
      const firstNew = target.tickets.findIndex((t) => !missing.some((m) => m.ticket.id === t.id))
      target.tickets.splice(firstNew === -1 ? target.tickets.length : firstNew, 0, ticket)
      continue
    }
    const copy: Phase = { ...phase, tickets: [ticket] }
    restored.set(phase.id, copy)
    const oldIndex = before.phases.findIndex((ph) => ph.id === phase.id)
    result.splice(Math.min(oldIndex, result.length), 0, copy)
  }
  return result
}
