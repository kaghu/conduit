import { useState } from 'react'
import { ChevronDown, FolderOpen, LayoutDashboard, PanelRightClose, PanelRightOpen, Plus } from 'lucide-react'
import { useAppStore } from '../../store'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { createPlanInteractive, editActivePlan, folderName, openPlan } from '@/lib/planner'
import { PlanCanvas } from './PlanCanvas'
import { PlannerChat } from './PlannerChat'
import { ExecutionPanel } from './ExecutionPanel'

const MODELS: { value: string | undefined; label: string }[] = [
  { value: undefined, label: 'Default model' },
  { value: 'opus', label: 'Opus' },
  { value: 'sonnet', label: 'Sonnet' },
  { value: 'haiku', label: 'Haiku' }
]

function PlannerHome() {
  const plans = useAppStore((s) => s.plans)
  return (
    <main className="main-panel items-center justify-center bg-surface">
      <div className="flex w-full max-w-md flex-col items-center gap-4 p-8 text-center">
        <LayoutDashboard className="size-8 text-text-faint" />
        <div>
          <h1 className="text-base font-semibold text-text-primary">Plan your next piece of work</h1>
          <p className="mt-1 text-sm text-text-muted">
            Pick a project folder, discuss it with the planner, turn the plan into tickets and run
            them with reviews and checks in between.
          </p>
        </div>
        <Button onClick={createPlanInteractive}>
          <Plus className="size-4" /> New plan
        </Button>
        {plans.length > 0 && (
          <div className="mt-2 flex w-full flex-col gap-1 text-left">
            <p className="text-xs font-medium text-text-muted">Recent</p>
            {plans.slice(0, 5).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => openPlan(p.id)}
                className="flex items-center justify-between rounded-md px-2 py-1.5 text-sm hover:bg-surface-hover"
              >
                <span className="truncate text-text-primary">{p.title}</span>
                <span className="ml-2 shrink-0 text-xs text-text-muted">{folderName(p.workdir)}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </main>
  )
}

export function PlannerView() {
  const plan = useAppStore((s) => s.activePlan)
  const accounts = useAppStore((s) => s.accounts)
  const [showPanel, setShowPanel] = useState(true)

  if (!plan) return <PlannerHome />

  const account = accounts.find((a) => a.id === plan.accountId)
  const model = MODELS.find((m) => m.value === plan.model) ?? { value: plan.model, label: plan.model ?? '' }

  const changeWorkdir = async () => {
    const dir = await window.conduit.dialog.pickDirectory(plan.workdir)
    if (dir) void editActivePlan((p) => ({ ...p, workdir: dir }))
  }

  return (
    <main className="main-panel bg-surface">
      <header className="titlebar-drag flex h-(--ds-tab-bar-height) shrink-0 items-center gap-2 border-b border-chrome-border bg-chrome px-3">
        <Input
          key={plan.id}
          defaultValue={plan.title}
          onBlur={(e) => {
            const title = e.target.value.trim()
            if (title && title !== plan.title) void editActivePlan((p) => ({ ...p, title }))
          }}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          className="titlebar-no-drag h-7 max-w-64 border-transparent bg-transparent px-1.5 text-sm font-semibold shadow-none hover:border-chrome-border"
        />
        <Button
          size="xs"
          variant="ghost"
          className="titlebar-no-drag text-text-secondary"
          title={plan.workdir}
          onClick={changeWorkdir}
        >
          <FolderOpen /> {folderName(plan.workdir)}
        </Button>

        <div className="ml-auto flex items-center gap-1">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="xs" variant="ghost" className="titlebar-no-drag text-text-secondary">
                {account?.alias ?? 'Account'} · {model.label} <ChevronDown />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuLabel className="text-xs text-text-muted">Run as</DropdownMenuLabel>
              {accounts.map((a) => (
                <DropdownMenuItem key={a.id} onSelect={() => editActivePlan((p) => ({ ...p, accountId: a.id }))}>
                  {a.alias}
                  {a.id === plan.accountId && ' ✓'}
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="text-xs text-text-muted">Model</DropdownMenuLabel>
              {MODELS.map((m) => (
                <DropdownMenuItem key={m.label} onSelect={() => editActivePlan((p) => ({ ...p, model: m.value }))}>
                  {m.label}
                  {m.value === plan.model && ' ✓'}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <Button
            size="icon-xs"
            variant="ghost"
            className="titlebar-no-drag text-text-secondary"
            title={showPanel ? 'Hide execution panel' : 'Show execution panel'}
            onClick={() => setShowPanel((v) => !v)}
          >
            {showPanel ? <PanelRightClose /> : <PanelRightOpen />}
          </Button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <div className="relative min-w-0 flex-1">
          <PlanCanvas plan={plan} />
          <PlannerChat plan={plan} />
        </div>
        {showPanel && <ExecutionPanel plan={plan} />}
      </div>
    </main>
  )
}
