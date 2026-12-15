import { v4 as uuidv4 } from 'uuid'
import type { ChatMessage, Phase, PlannerEvent, Ticket } from '../shared/types'
import { runHeadless, type HeadlessHandle } from './claude-headless'
import { getPlan, updatePlan } from './plan-store'
import { TICKET_STATUS_LABELS, keepStartedTickets, startedTickets } from '../shared/ticket-status'

const PLAN_FENCE = 'conduit-plan'

const SYSTEM_PROMPT = `You are the planning agent inside Conduit, a tool that turns plans into executable tickets for Claude Code.
Discuss the user's goal, read the repository as needed, and ask clarifying questions when something is ambiguous.
Do not modify files. When the user asks you to produce or update the plan, reply with a short summary followed by exactly one fenced code block tagged \`${PLAN_FENCE}\` containing JSON of this shape:
{"phases":[{"id":"p1","title":"...","summary":"...","tickets":[{"id":"t1","title":"...","description":"what to build and how, enough for an engineer agent to execute alone","acceptance":["..."],"files":["path/likely/touched"],"dependsOn":["t0"]}]}]}
Rules: phases are ordered; tickets are small enough for one focused agent session; ids are unique across the plan; when updating, keep the ids of tickets that did not change.\nNever remove a ticket that has been started or finished, even when its work is already in the repository: keep it with the same id, title and phase. Conduit tracks its status separately.`

const GENERATE_PROMPT = `Produce the full plan now as a \`${PLAN_FENCE}\` block, based on everything we discussed.`

const active = new Map<string, HeadlessHandle>()

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim() ? v.trim() : undefined
}

function strList(v: unknown): string[] | undefined {
  if (!Array.isArray(v)) return undefined
  const list = v.map(str).filter((s): s is string => !!s)
  return list.length ? list : undefined
}

/** Extract and validate the last `conduit-plan` block. Returns null when absent or malformed. */
export function extractPhases(text: string): Phase[] | null {
  const re = new RegExp('```' + PLAN_FENCE + '\\s*\\n([\\s\\S]*?)```', 'g')
  let body: string | undefined
  for (const m of text.matchAll(re)) body = m[1]
  if (!body) return null
  let data: unknown
  try {
    data = JSON.parse(body)
  } catch {
    return null
  }
  const rawPhases = (data as { phases?: unknown })?.phases
  if (!Array.isArray(rawPhases)) return null

  const seen = new Set<string>()
  const uniqueId = (candidate: string | undefined): string => {
    const id = candidate && !seen.has(candidate) ? candidate : uuidv4()
    seen.add(id)
    return id
  }

  const phases: Phase[] = []
  for (const rp of rawPhases as Record<string, unknown>[]) {
    const title = str(rp?.title)
    if (!title) continue
    const tickets: Ticket[] = []
    for (const rt of (Array.isArray(rp.tickets) ? rp.tickets : []) as Record<string, unknown>[]) {
      const tTitle = str(rt?.title)
      if (!tTitle) continue
      tickets.push({
        id: uniqueId(str(rt.id)),
        title: tTitle,
        description: str(rt.description) ?? '',
        acceptance: strList(rt.acceptance),
        files: strList(rt.files),
        dependsOn: strList(rt.dependsOn)
      })
    }
    phases.push({ id: uniqueId(str(rp.id)), title, summary: str(rp.summary), tickets })
  }
  return phases.length ? phases : null
}

function message(role: ChatMessage['role'], text: string): ChatMessage {
  return { id: uuidv4(), role, text, createdAt: new Date().toISOString() }
}

export async function sendPlannerMessage(
  planId: string,
  userText: string,
  generate: boolean,
  emit: (e: PlannerEvent) => void
): Promise<void> {
  if (active.has(planId)) throw new Error('Planner is already responding for this plan')
  const text = userText.trim() || (generate ? GENERATE_PROMPT : '')
  if (!text) return
  let prompt = generate && userText.trim() ? `${userText.trim()}\n\n${GENERATE_PROMPT}` : text
  if (generate) {
    const current = await getPlan(planId)
    const started = current ? startedTickets(current) : []
    if (started.length) {
      const list = started
        .map(({ ticket, phase, status }) => `- ${ticket.id} "${ticket.title}" (phase ${phase.id}): ${TICKET_STATUS_LABELS[status]}`)
        .join('\n')
      prompt += `\n\nThese tickets are already started or finished. Keep each of them in the plan with the same id:\n${list}`
    }
  }

  let plan = await updatePlan(planId, (p) => {
    p.messages.push(message('user', text))
  })
  emit({ planId, kind: 'plan', plan })

  let assistantText = ''
  const handle = runHeadless({
    accountId: plan.accountId,
    cwd: plan.workdir,
    prompt,
    resume: plan.plannerSessionId,
    model: plan.model,
    permissionMode: 'plan',
    appendSystemPrompt: SYSTEM_PROMPT,
    onEvent: (event) => {
      if (event.type === 'text') assistantText += (assistantText ? '\n\n' : '') + event.text
      emit({ planId, kind: 'stream', event })
    }
  })
  active.set(planId, handle)

  try {
    const result = await handle.done
    const reply = assistantText || result.text
    // Only "Generate plan" may replace the plan; ordinary chat replies never touch it.
    const phases = generate && !result.isError ? extractPhases(reply) : null
    plan = await updatePlan(planId, (p) => {
      if (result.sessionId) p.plannerSessionId = result.sessionId
      p.messages.push(message(result.isError ? 'error' : 'assistant', result.isError ? result.text : reply))
      // Started and finished tickets stay in the plan even if the new plan dropped them.
      if (phases) p.phases = keepStartedTickets(p, phases)
    })
    if (result.isError) emit({ planId, kind: 'error', message: result.text, plan })
    else if (generate && !phases) {
      emit({ planId, kind: 'error', message: 'The reply did not contain a valid plan block.', plan })
    } else emit({ planId, kind: 'done', plan })
  } finally {
    active.delete(planId)
  }
}

export function cancelPlanner(planId: string): void {
  active.get(planId)?.cancel()
}

export function isPlannerBusy(planId: string): boolean {
  return active.has(planId)
}
