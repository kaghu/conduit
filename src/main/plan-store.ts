import { app } from 'electron'
import fs from 'node:fs/promises'
import path from 'node:path'
import { v4 as uuidv4 } from 'uuid'
import type { Plan, PlanSummary, StreamEvent } from '../shared/types'

const CONDUIT_DIR = path.join(app.getPath('home'), '.conduit')
const PLANS_DIR = path.join(CONDUIT_DIR, 'plans')
const RUNS_DIR = path.join(CONDUIT_DIR, 'runs')
const ID = /^[A-Za-z0-9-]+$/

function planPath(planId: string): string {
  if (!ID.test(planId)) throw new Error(`Invalid plan id: ${planId}`)
  return path.join(PLANS_DIR, `${planId}.json`)
}

async function writeAtomic(file: string, data: string): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  await fs.writeFile(tmp, data, 'utf-8')
  await fs.rename(tmp, file)
}

/** All plans, or only those owned by `accountId`. */
export async function listPlans(accountId?: string): Promise<PlanSummary[]> {
  await fs.mkdir(PLANS_DIR, { recursive: true })
  const files = (await fs.readdir(PLANS_DIR)).filter((f) => f.endsWith('.json'))
  const plans = await Promise.all(files.map((f) => getPlan(f.slice(0, -5)).catch(() => null)))
  return plans
    .filter((p): p is Plan => p !== null && (!accountId || p.accountId === accountId))
    .map(({ id, title, accountId, workdir, updatedAt }) => ({ id, title, accountId, workdir, updatedAt }))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

export async function getPlan(planId: string): Promise<Plan | null> {
  try {
    return JSON.parse(await fs.readFile(planPath(planId), 'utf-8')) as Plan
  } catch {
    return null
  }
}

export async function savePlan(plan: Plan): Promise<Plan> {
  const saved = { ...plan, updatedAt: new Date().toISOString() }
  await writeAtomic(planPath(plan.id), JSON.stringify(saved, null, 2))
  return saved
}

export async function createPlan(data: Pick<Plan, 'title' | 'accountId' | 'workdir'>): Promise<Plan> {
  const now = new Date().toISOString()
  return savePlan({
    id: uuidv4(),
    title: data.title,
    accountId: data.accountId,
    workdir: data.workdir,
    messages: [],
    phases: [],
    run: { id: uuidv4(), status: 'idle', items: [] },
    createdAt: now,
    updatedAt: now
  })
}

export async function deletePlan(planId: string): Promise<void> {
  const plan = await getPlan(planId)
  await fs.rm(planPath(planId), { force: true })
  if (plan) await fs.rm(path.join(RUNS_DIR, plan.run.id), { recursive: true, force: true })
}

function logPath(runId: string, itemId: string): string {
  if (!ID.test(runId) || !ID.test(itemId)) throw new Error('Invalid log id')
  return path.join(RUNS_DIR, runId, `${itemId}.jsonl`)
}

export async function appendLog(runId: string, itemId: string, event: StreamEvent): Promise<void> {
  const file = logPath(runId, itemId)
  await fs.mkdir(path.dirname(file), { recursive: true })
  await fs.appendFile(file, `${JSON.stringify(event)}\n`, 'utf-8')
}

export async function resetLog(runId: string, itemId: string): Promise<void> {
  await fs.rm(logPath(runId, itemId), { force: true })
}

export async function readLog(runId: string, itemId: string): Promise<StreamEvent[]> {
  try {
    const text = await fs.readFile(logPath(runId, itemId), 'utf-8')
    return text
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l) as StreamEvent)
  } catch {
    return []
  }
}

// Planner, run manager and renderer all write the same plan file. Serialise
// read-modify-write per plan so concurrent writers can't drop each other's fields.
const queues = new Map<string, Promise<unknown>>()

export function updatePlan(planId: string, mutate: (plan: Plan) => Plan | void): Promise<Plan> {
  const prev = queues.get(planId) ?? Promise.resolve()
  const next = prev
    .catch(() => undefined)
    .then(async () => {
      const plan = await getPlanRaw(planId)
      if (!plan) throw new Error(`Plan not found: ${planId}`)
      return savePlan(mutate(plan) ?? plan)
    })
  queues.set(planId, next)
  return next
}

async function getPlanRaw(planId: string): Promise<Plan | null> {
  try {
    return JSON.parse(await fs.readFile(planPath(planId), 'utf-8')) as Plan
  } catch {
    return null
  }
}

/** Runs can't survive an app restart — call once at boot to re-queue interrupted items. */
export async function recoverInterruptedRuns(): Promise<void> {
  for (const summary of await listPlans()) {
    const plan = await getPlan(summary.id)
    if (plan?.run.status !== 'running') continue
    await updatePlan(plan.id, (p) => {
      p.run.status = 'cancelled'
      p.run.items = p.run.items.map((i) => (i.status === 'running' ? { ...i, status: 'queued' } : i))
    })
  }
}
