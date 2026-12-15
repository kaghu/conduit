import type { ExecItem, InstructionKind, Plan, Ticket } from '../../shared/types'
import { useAppStore } from '../store'

export const INSTRUCTION_LABELS: Record<InstructionKind, string> = {
  review: 'Review changes',
  security: 'Security check',
  test: 'Run tests',
  compact: 'Compact context',
  clear: 'Clear context',
  custom: 'Custom instruction'
}

export function folderName(dir: string): string {
  return dir.split(/[\\/]/).filter(Boolean).pop() ?? dir
}

export async function openPlan(planId: string): Promise<void> {
  const plan = await window.conduit.plan.get(planId)
  const s = useAppStore.getState()
  s.setActivePlan(plan)
  s.setView('planner')
}

export async function createPlanInteractive(): Promise<void> {
  const s = useAppStore.getState()
  // New plans always belong to the active account.
  const account = s.accounts.find((a) => a.id === s.activeAccountId)
  if (!account) return
  const workdir = await window.conduit.dialog.pickDirectory(account.workspaceDir)
  if (!workdir) return
  const plan = await window.conduit.plan.create({
    title: `${folderName(workdir)} plan`,
    accountId: account.id,
    workdir
  })
  s.setActivePlan(plan)
  s.setView('planner')
}

/** Apply an edit to the active plan optimistically, then persist renderer-owned fields. */
export async function editActivePlan(mutate: (plan: Plan) => Plan): Promise<void> {
  const s = useAppStore.getState()
  if (!s.activePlan) return
  const next = mutate(s.activePlan)
  s.setActivePlan(next)
  const saved = await window.conduit.plan.save(next)
  // Only adopt the saved copy if nothing newer was applied meanwhile.
  if (useAppStore.getState().activePlan === next) s.setActivePlan(saved)
}

function newItem(partial: Omit<ExecItem, 'id' | 'status'>): ExecItem {
  return { id: crypto.randomUUID(), status: 'queued', ...partial }
}

export function addTicketToStack(ticketId: string): Promise<void> {
  return editActivePlan((p) => ({
    ...p,
    run: { ...p.run, items: [...p.run.items, newItem({ kind: 'ticket', ticketId })] }
  }))
}

export function addInstructionToStack(instruction: InstructionKind, extraPrompt?: string): Promise<void> {
  return editActivePlan((p) => ({
    ...p,
    run: { ...p.run, items: [...p.run.items, newItem({ kind: 'instruction', instruction, extraPrompt })] }
  }))
}

export function updateStackItem(itemId: string, patch: Partial<ExecItem>): Promise<void> {
  return editActivePlan((p) => ({
    ...p,
    run: { ...p.run, items: p.run.items.map((i) => (i.id === itemId ? { ...i, ...patch } : i)) }
  }))
}

export function removeStackItem(itemId: string): Promise<void> {
  return editActivePlan((p) => ({
    ...p,
    run: { ...p.run, items: p.run.items.filter((i) => i.id !== itemId) }
  }))
}

export function moveStackItem(itemId: string, toIndex: number): Promise<void> {
  return editActivePlan((p) => {
    const items = [...p.run.items]
    const from = items.findIndex((i) => i.id === itemId)
    if (from < 0) return p
    const [item] = items.splice(from, 1)
    items.splice(Math.max(0, Math.min(toIndex, items.length)), 0, item)
    return { ...p, run: { ...p.run, items } }
  })
}

export function updateTicket(ticketId: string, patch: Partial<Ticket>): Promise<void> {
  return editActivePlan((p) => ({
    ...p,
    phases: p.phases.map((ph) => ({
      ...ph,
      tickets: ph.tickets.map((t) => (t.id === ticketId ? { ...t, ...patch } : t))
    }))
  }))
}

export function findTicket(plan: Plan, ticketId?: string): Ticket | undefined {
  for (const phase of plan.phases) {
    const t = phase.tickets.find((x) => x.id === ticketId)
    if (t) return t
  }
  return undefined
}

/** Open `claude --resume <session>` for a run item in the Terminals view. */
export async function openSessionInTerminal(plan: Plan, sessionId: string, title: string): Promise<void> {
  const s = useAppStore.getState()
  const terminalId = await window.conduit.terminal.create(plan.accountId, plan.workdir, sessionId)
  s.setActiveAccount(plan.accountId)
  s.addTab(plan.accountId, {
    id: terminalId,
    accountId: plan.accountId,
    title,
    createdAt: new Date().toISOString()
  })
  s.setView('terminals')
}
