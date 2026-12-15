import type { ExecItem, Plan, RunEvent } from '../shared/types'
import { runHeadless, type HeadlessHandle } from './claude-headless'
import { INSTRUCTION_PROMPTS, ticketPrompt } from './instruction-presets'
import { appendLog, getPlan, readLog, resetLog, updatePlan } from './plan-store'

interface ActiveRun {
  stopped: boolean
  handle?: HeadlessHandle
}

const active = new Map<string, ActiveRun>()

function now(): string {
  return new Date().toISOString()
}

function promptFor(plan: Plan, item: ExecItem): string | { error: string } {
  if (item.kind === 'ticket') {
    for (const phase of plan.phases) {
      const ticket = phase.tickets.find((t) => t.id === item.ticketId)
      if (ticket) return ticketPrompt(plan, phase, ticket, item.extraPrompt)
    }
    return { error: 'Ticket no longer exists in the plan' }
  }
  if (item.instruction === 'custom') {
    return item.extraPrompt?.trim() || { error: 'Custom instruction is empty' }
  }
  if (!item.instruction || item.instruction === 'clear') return { error: 'Not a runnable instruction' }
  const base = INSTRUCTION_PROMPTS[item.instruction]
  // Slash commands must stay bare; other presets can take extra guidance.
  return item.extraPrompt?.trim() && !base.startsWith('/') ? `${base}\n\n${item.extraPrompt.trim()}` : base
}

function patchItem(plan: Plan, itemId: string, patch: Partial<ExecItem>): void {
  plan.run.items = plan.run.items.map((i) => (i.id === itemId ? { ...i, ...patch } : i))
}

/** Run queued items of a plan's stack one after another, stopping on the first failure. */
export async function startRun(planId: string, emit: (e: RunEvent) => void): Promise<void> {
  if (active.has(planId)) throw new Error('Run already in progress')
  const state: ActiveRun = { stopped: false }
  active.set(planId, state)

  const publish = async (mutate: (p: Plan) => void): Promise<Plan> => {
    const plan = await updatePlan(planId, mutate)
    emit({ planId, kind: 'run', run: plan.run })
    return plan
  }

  try {
    let plan = await publish((p) => {
      p.run.status = 'running'
    })

    for (;;) {
      const item = plan.run.items.find((i) => i.status === 'queued')
      if (!item || state.stopped) break

      if (item.kind === 'instruction' && item.instruction === 'clear') {
        plan = await publish((p) => {
          p.run.currentSessionId = undefined
          patchItem(p, item.id, { status: 'done', startedAt: now(), endedAt: now() })
        })
        continue
      }

      const prompt = promptFor(plan, item)
      if (typeof prompt !== 'string') {
        plan = await publish((p) => {
          patchItem(p, item.id, { status: 'failed', error: prompt.error, endedAt: now() })
          p.run.status = 'failed'
        })
        return
      }

      await resetLog(plan.run.id, item.id)
      plan = await publish((p) => patchItem(p, item.id, { status: 'running', startedAt: now(), error: undefined }))

      const runId = plan.run.id
      state.handle = runHeadless({
        accountId: plan.accountId,
        cwd: plan.workdir,
        prompt,
        resume: plan.run.currentSessionId,
        model: plan.model,
        permissionMode: 'acceptEdits',
        onEvent: (event) => {
          void appendLog(runId, item.id, event)
          emit({ planId, kind: 'item-event', itemId: item.id, event })
        }
      })
      const result = await state.handle.done
      state.handle = undefined

      const status = state.stopped ? 'cancelled' : result.isError ? 'failed' : 'done'
      plan = await publish((p) => {
        patchItem(p, item.id, {
          status,
          endedAt: now(),
          sessionId: result.sessionId,
          costUsd: result.costUsd,
          error: result.isError ? result.text : undefined
        })
        if (result.sessionId) p.run.currentSessionId = result.sessionId
        if (status !== 'done') p.run.status = status
      })
      if (status !== 'done') return
    }

    await publish((p) => {
      p.run.status = state.stopped ? 'cancelled' : 'done'
    })
  } catch (err) {
    const plan = await getPlan(planId)
    if (plan) {
      await publish((p) => {
        p.run.status = 'failed'
        p.run.items = p.run.items.map((i) =>
          i.status === 'running' ? { ...i, status: 'failed', error: (err as Error).message } : i
        )
      })
    }
  } finally {
    active.delete(planId)
  }
}

export function stopRun(planId: string): void {
  const state = active.get(planId)
  if (!state) return
  state.stopped = true
  state.handle?.cancel()
}

export function isRunActive(planId: string): boolean {
  return active.has(planId)
}

export async function readItemLog(planId: string, itemId: string) {
  const plan = await getPlan(planId)
  return plan ? readLog(plan.run.id, itemId) : []
}
