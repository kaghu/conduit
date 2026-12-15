import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parsePlan, setStepChecked } from './plan'

const SAMPLE = `# Demo Plan

> intro with a checkbox-looking line outside tasks
- [ ] not a step

## Stage A

### Task 1: First thing

- [x] **Step 1: done**
- [ ] **Step 2: open**

\`\`\`md
### Task 99: inside a fence
- [ ] fake step
\`\`\`

### Task 2: Second thing

**Depends on:** Task 1

- [ ] only step

## Stage B

### Task 3: Third thing
Depends on: Task 1, Task 2

- [x] a
- [x] b

## Notes

Nothing here.
`

describe('parsePlan', () => {
  const plan = parsePlan(SAMPLE)

  it('reads the title and ignores content before the first task', () => {
    expect(plan.title).toBe('Demo Plan')
    expect(plan.tasks).toHaveLength(3)
  })

  it('builds stages only from headings that contain tasks', () => {
    expect(plan.stages.map((s) => s.title)).toEqual(['Stage A', 'Stage B'])
    expect(plan.stages[0].taskIds).toEqual(['task-1', 'task-2'])
  })

  it('ignores headings and checkboxes inside code fences', () => {
    expect(plan.tasks.find((t) => t.number === 99)).toBeUndefined()
    expect(plan.tasks[0].steps).toHaveLength(2)
  })

  it('derives task, stage and plan status from checkboxes', () => {
    expect(plan.tasks.map((t) => t.status)).toEqual(['in-progress', 'todo', 'done'])
    expect(plan.stages.map((s) => s.status)).toEqual(['in-progress', 'done'])
    expect(plan.done).toBe(3)
    expect(plan.total).toBe(5)
    expect(plan.status).toBe('in-progress')
  })

  it('parses declared dependencies and infers sequential ones otherwise', () => {
    expect(plan.tasks[0].dependsOn).toEqual([])
    expect(plan.tasks[1].dependsOn).toEqual(['task-1'])
    expect(plan.tasks[1].dependsInferred).toBe(false)
    expect(plan.tasks[2].dependsOn).toEqual(['task-1', 'task-2'])
  })

  it('infers the previous task when nothing is declared', () => {
    const p = parsePlan('### Task 1: a\n- [ ] x\n### Task 2: b\n- [ ] y\n')
    expect(p.tasks[1].dependsOn).toEqual(['task-1'])
    expect(p.tasks[1].dependsInferred).toBe(true)
    expect(p.stages).toHaveLength(1)
    expect(p.stages[0].title).toBe('Tasks')
  })

  it('handles CRLF and an empty document', () => {
    expect(parsePlan('### Task 1: a\r\n- [x] done\r\n').tasks[0].status).toBe('done')
    const empty = parsePlan('')
    expect(empty.tasks).toEqual([])
    expect(empty.status).toBe('todo')
  })

  it('parses the real shadcn migration plan', () => {
    const real = parsePlan(
      readFileSync(
        new URL('../../docs/superpowers/plans/2026-07-15-shadcn-chrome-migration.md', import.meta.url),
        'utf8'
      )
    )
    expect(real.tasks.length).toBeGreaterThanOrEqual(7)
    expect(real.tasks[0].title).toMatch(/Scaffold/)
    // Meta `##` sections ("File Structure") must not become a stage.
    expect(real.stages.map((s) => s.title)).toEqual(['Tasks'])
    expect(real.total).toBeGreaterThan(0)
  })
})

describe('setStepChecked', () => {
  it('flips only the targeted checkbox', () => {
    const out = setStepChecked(SAMPLE, parsePlan(SAMPLE).tasks[0].steps[1].line, true)
    expect(parsePlan(out).tasks[0].status).toBe('done')
    expect(out.replace('- [x] **Step 2: open**', '- [ ] **Step 2: open**')).toBe(SAMPLE)
  })

  it('unchecks and preserves CRLF line endings', () => {
    const crlf = '### Task 1: a\r\n- [x] one\r\n'
    expect(setStepChecked(crlf, 2, false)).toBe('### Task 1: a\r\n- [ ] one\r\n')
  })

  it('throws when the line is not a checkbox step', () => {
    expect(() => setStepChecked(SAMPLE, 1, true)).toThrow(/not a checkbox/)
  })
})
