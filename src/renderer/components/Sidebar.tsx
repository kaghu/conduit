import { useEffect } from 'react'
import { LayoutDashboard, Plus, SquareTerminal, Trash2 } from 'lucide-react'
import { useAppStore } from '../store'
import { ResizeHandle } from './ResizeHandle'
import { UserMenu } from './UserMenu'
import { Separator } from '@/components/ui/separator'
import { cn } from '@/lib/utils'
import { createPlanInteractive, openPlan } from '@/lib/planner'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger
} from '@/components/ui/context-menu'

function NavItem({
  icon,
  label,
  active,
  onClick,
  action
}: {
  icon: React.ReactNode
  label: string
  active: boolean
  onClick: () => void
  action?: React.ReactNode
}) {
  return (
    <div
      className={cn(
        'group titlebar-no-drag flex h-8 items-center gap-2 rounded-md px-2 text-sm',
        active ? 'bg-chrome-active text-text-primary' : 'text-text-secondary hover:bg-chrome-hover'
      )}
    >
      <button type="button" onClick={onClick} className="flex min-w-0 flex-1 items-center gap-2">
        {icon}
        <span className="truncate font-medium">{label}</span>
      </button>
      {action}
    </div>
  )
}

export function Sidebar() {
  const { view, setView, plans, setPlans, activePlan, setActivePlan, tabs, activeAccountId } =
    useAppStore()
  const terminalCount = activeAccountId ? (tabs[activeAccountId]?.length ?? 0) : 0

  useEffect(() => {
    if (!activeAccountId) return
    let current = true
    window.conduit.plan.list(activeAccountId).then((list) => current && setPlans(list))
    return () => {
      current = false
    }
  }, [activeAccountId, setPlans])

  const handleDeletePlan = async (planId: string) => {
    await window.conduit.plan.delete(planId)
    setPlans(useAppStore.getState().plans.filter((p) => p.id !== planId))
    if (useAppStore.getState().activePlan?.id === planId) setActivePlan(null)
  }

  return (
    // Only the top strip drags the window: a drag region under the whole
    // sidebar swallows clicks on popups that open over it (the account menu).
    <aside className="sidebar-rail relative flex shrink-0 flex-col border-r border-chrome-border bg-chrome">
      <div className="titlebar-drag sidebar-drag-strip" aria-hidden />
      <nav className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto">
        <NavItem
          icon={<LayoutDashboard className="size-4" />}
          label="Planner"
          active={view === 'planner' && !activePlan}
          onClick={() => {
            setView('planner')
          }}
          action={
            <button
              type="button"
              title="New plan"
              onClick={createPlanInteractive}
              className="rounded p-0.5 text-text-muted hover:bg-chrome-active hover:text-text-primary"
            >
              <Plus className="size-4" />
            </button>
          }
        />
        <div className="ml-4 flex flex-col gap-0.5 border-l border-chrome-border pl-2">
          {plans.length === 0 && <p className="px-2 py-1 text-xs text-text-muted">No plans yet</p>}
          {plans.map((plan) => (
            <ContextMenu key={plan.id}>
              <ContextMenuTrigger asChild>
                <button
                  type="button"
                  onClick={() => openPlan(plan.id)}
                  className={cn(
                    'titlebar-no-drag truncate rounded-md px-2 py-1 text-left text-sm',
                    view === 'planner' && activePlan?.id === plan.id
                      ? 'bg-chrome-active text-text-primary'
                      : 'text-text-secondary hover:bg-chrome-hover'
                  )}
                >
                  {plan.title}
                </button>
              </ContextMenuTrigger>
              <ContextMenuContent>
                <ContextMenuItem variant="destructive" onSelect={() => handleDeletePlan(plan.id)}>
                  <Trash2 className="size-4" />
                  Delete plan
                </ContextMenuItem>
              </ContextMenuContent>
            </ContextMenu>
          ))}
        </div>

        <div className="mt-2">
          <NavItem
            icon={<SquareTerminal className="size-4" />}
            label="Terminals"
            active={view === 'terminals'}
            onClick={() => setView('terminals')}
            action={
              terminalCount > 0 ? (
                <span className="text-xs text-text-muted">{terminalCount}</span>
              ) : undefined
            }
          />
        </div>
      </nav>

      <Separator className="my-2 bg-chrome-border" />
      <UserMenu />
      <ResizeHandle panel="sidebar" edge="right" />
    </aside>
  )
}
