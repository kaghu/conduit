// Pure plan-markdown parsing. No Node/Electron imports so it can run in main,
// renderer and tests. Understands superpowers-style plans:
//   `## Stage` headings, `### Task N: Title` tickets, `- [ ]` / `- [x]` steps.

export type TaskStatus = 'todo' | 'in-progress' | 'done'

export interface PlanStep {
  text: string
  checked: boolean
  /** 1-based line number in the source markdown. */
  line: number
}

export interface PlanTask {
  id: string
  /** The N in "Task N", or null when the heading has no number. */
  number: number | null
  title: string
  line: number
  steps: PlanStep[]
  /** Ids of tasks that must finish first. */
  dependsOn: string[]
  /** True when dependsOn was inferred (previous task) rather than declared. */
  dependsInferred: boolean
  status: TaskStatus
  done: number
  total: number
}

export interface PlanStage {
  id: string
  title: string
  line: number
  taskIds: string[]
  status: TaskStatus
  done: number
  total: number
}

export interface Plan {
  title: string
  stages: PlanStage[]
  tasks: PlanTask[]
  status: TaskStatus
  done: number
  total: number
}

const FENCE = /^\s*(```|~~~)/
const STEP = /^(\s*[-*]\s+\[)([ xX])(\]\s+)(.*)$/
const TASK_HEADING = /^###\s+Task\s+(\d+)\s*[:.\-–—]?\s*(.*)$/i
const DEPENDS = /^\s*\**\s*depends on\s*:?\s*\**\s*(.+)$/i

function statusOf(done: number, total: number): TaskStatus {
  if (total === 0 || done === 0) return 'todo'
  return done === total ? 'done' : 'in-progress'
}

function taskId(number: number | null, line: number): string {
  return number === null ? `task-L${line}` : `task-${number}`
}

export function parsePlan(markdown: string): Plan {
  const lines = markdown.split(/\r?\n/)
  const tasks: PlanTask[] = []
  const stages: PlanStage[] = []
  let title = ''
  let inFence = false
  let currentTask: PlanTask | null = null
  let currentStage: PlanStage | null = null
  // A `## ` heading only becomes a stage once a task appears under it.
  let pendingStage: { title: string; line: number } | null = null
  const dependsText = new Map<string, string>()

  lines.forEach((raw, i) => {
    const lineNo = i + 1
    if (FENCE.test(raw)) {
      inFence = !inFence
      return
    }
    if (inFence) return

    if (!title) {
      const h1 = /^#\s+(.+)$/.exec(raw)
      if (h1) {
        title = h1[1].trim()
        return
      }
    }

    const h2 = /^##\s+(.+)$/.exec(raw)
    if (h2) {
      currentTask = null
      pendingStage = { title: h2[1].trim(), line: lineNo }
      return
    }

    const th = TASK_HEADING.exec(raw)
    if (th) {
      const number = Number(th[1])
      const task: PlanTask = {
        id: taskId(number, lineNo),
        number,
        title: th[2].trim() || `Task ${number}`,
        line: lineNo,
        steps: [],
        dependsOn: [],
        dependsInferred: false,
        status: 'todo',
        done: 0,
        total: 0
      }
      if (pendingStage) {
        currentStage = {
          id: `stage-L${pendingStage.line}`,
          title: pendingStage.title,
          line: pendingStage.line,
          taskIds: [],
          status: 'todo',
          done: 0,
          total: 0
        }
        stages.push(currentStage)
        pendingStage = null
      }
      if (!currentStage) {
        // Tasks before any `## ` heading, or in plans with none.
        currentStage = { id: 'stage-default', title: 'Tasks', line: 0, taskIds: [], status: 'todo', done: 0, total: 0 }
        stages.push(currentStage)
      }
      currentStage.taskIds.push(task.id)
      tasks.push(task)
      currentTask = task
      return
    }

    if (!currentTask) return

    const dep = DEPENDS.exec(raw)
    if (dep) {
      dependsText.set(currentTask.id, dep[1])
      return
    }

    const step = STEP.exec(raw)
    if (step) {
      currentTask.steps.push({ text: step[4].trim(), checked: step[2] !== ' ', line: lineNo })
    }
  })

  // Resolve dependencies now that every task id is known.
  const ids = new Set(tasks.map((t) => t.id))
  tasks.forEach((task, idx) => {
    const text = dependsText.get(task.id)
    if (text !== undefined) {
      const declared = [...text.matchAll(/task\s+(\d+)/gi)]
        .map((m) => `task-${m[1]}`)
        .filter((id) => ids.has(id) && id !== task.id)
      task.dependsOn = [...new Set(declared)]
    } else if (idx > 0) {
      task.dependsOn = [tasks[idx - 1].id]
      task.dependsInferred = true
    }
    task.total = task.steps.length
    task.done = task.steps.filter((s) => s.checked).length
    task.status = statusOf(task.done, task.total)
  })

  // Superpowers plans put meta sections ("Global Constraints", "File Structure")
  // before the tasks, so a lone `## ` heading says nothing about stages. Only
  // honour `## ` stages when at least two of them actually group tasks.
  if (stages.length < 2 && tasks.length > 0) {
    stages.splice(0, stages.length, {
      id: 'stage-default',
      title: 'Tasks',
      line: 0,
      taskIds: tasks.map((t) => t.id),
      status: 'todo',
      done: 0,
      total: 0
    })
  }

  const byId = new Map(tasks.map((t) => [t.id, t]))
  for (const stage of stages) {
    for (const id of stage.taskIds) {
      const t = byId.get(id)
      if (t) {
        stage.done += t.done
        stage.total += t.total
      }
    }
    stage.status = statusOf(stage.done, stage.total)
  }

  const done = tasks.reduce((n, t) => n + t.done, 0)
  const total = tasks.reduce((n, t) => n + t.total, 0)
  return { title, stages, tasks, status: statusOf(done, total), done, total }
}

/**
 * Returns the markdown with the checkbox on `line` (1-based) set to `checked`.
 * Throws if that line is not a checkbox step, so a stale board can't corrupt
 * an unrelated line after the file changed underneath it.
 */
export function setStepChecked(markdown: string, line: number, checked: boolean): string {
  const eol = markdown.includes('\r\n') ? '\r\n' : '\n'
  const lines = markdown.split(/\r?\n/)
  const raw = lines[line - 1]
  const m = raw === undefined ? null : STEP.exec(raw)
  if (!m) throw new Error(`Line ${line} is not a checkbox step`)
  lines[line - 1] = `${m[1]}${checked ? 'x' : ' '}${m[3]}${m[4]}`
  return lines.join(eol)
}
