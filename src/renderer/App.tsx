import { useEffect, useLayoutEffect, useState } from 'react'
import type { Plan } from '../shared/types'
import { useAppStore } from './store'
import { Sidebar } from './components/Sidebar'
import { MainArea } from './components/MainArea'
import { AddAccountModal } from './components/AddAccountModal'
import { WelcomePage } from './components/WelcomePage'
import { PlannerView } from './components/planner/PlannerView'

export function App() {
  const { setAccounts, setActiveAccount, showAddAccount, accounts, activeAccountId, view } =
    useAppStore()
  const panelWidths = useAppStore((s) => s.panelWidths)
  const [isLoading, setIsLoading] = useState(true)

  // User-resized panels override the width tokens. The vw caps keep room for the
  // main view when the window is narrower than it was when the width was chosen.
  useLayoutEffect(() => {
    const { style } = document.documentElement
    const apply = (token: string, width: number | null, cap: string) => {
      if (width === null) style.removeProperty(token)
      else style.setProperty(token, `min(${width}px, ${cap})`)
    }
    apply('--ds-sidebar-width', panelWidths.sidebar, '30vw')
    apply('--ds-execution-width', panelWidths.execution, '40vw')
  }, [panelWidths])

  // Keep the native Accounts menu in sync with the store.
  useEffect(() => {
    window.conduit.menu.sync({
      accounts: accounts.map(({ id, alias }) => ({ id, alias })),
      activeAccountId
    })
  }, [accounts, activeAccountId])

  // Handle native menu clicks (read fresh state via getState to avoid re-subscribing).
  useEffect(() => {
    return window.conduit.menu.onAction(async (action) => {
      const s = useAppStore.getState()
      if (s.accounts.length === 0) return
      if (action.type === 'select-account') s.setActiveAccount(action.accountId)
      else if (action.type === 'add-account') s.setShowAddAccount(true)
      else {
        for (const tab of s.tabs[action.accountId] ?? []) window.conduit.terminal.close(tab.id)
        await window.conduit.account.delete(action.accountId)
        s.removeAccount(action.accountId)
      }
    })
  }, [])

  // Planner and run events update whichever plan they belong to if it is open.
  useEffect(() => {
    const adopt = (plan: Plan) => {
      const s = useAppStore.getState()
      if (s.activePlan?.id === plan.id) s.setActivePlan(plan)
    }
    const offPlanner = window.conduit.planner.onEvent((e) => {
      const s = useAppStore.getState()
      if (e.kind === 'stream') s.appendPlannerStream(e.planId, e.event)
      else if (e.kind === 'plan') adopt(e.plan)
      else {
        s.setPlannerBusy(e.planId, false)
        if (e.plan) adopt(e.plan)
        if (e.kind === 'error' && !e.plan) console.error('Planner error:', e.message)
      }
    })
    const offRun = window.conduit.run.onEvent((e) => {
      const s = useAppStore.getState()
      if (e.kind === 'item-event') {
        s.appendItemStream(e.itemId, e.event)
        return
      }
      if (s.activePlan?.id === e.planId) {
        // Fresh live stream whenever an item starts running.
        for (const item of e.run.items) {
          const prev = s.activePlan.run.items.find((i) => i.id === item.id)
          if (item.status === 'running' && prev?.status !== 'running') s.resetItemStream(item.id)
        }
        s.setActivePlan({ ...s.activePlan, run: e.run })
      }
    })
    return () => {
      offPlanner()
      offRun()
    }
  }, [])

  useEffect(() => {
    window.conduit.account.list().then((accounts) => {
      setAccounts(accounts)
      if (accounts.length > 0) {
        setActiveAccount(accounts[0].id)
      }
      setIsLoading(false)
    })
  }, [setAccounts, setActiveAccount])

  if (isLoading) {
    return <div className="flex h-full w-full bg-terminal" />
  }

  if (accounts.length === 0) {
    return <WelcomePage />
  }

  return (
    <div className="application-shell">
      <Sidebar />
      {view === 'planner' ? <PlannerView /> : <MainArea />}
      {showAddAccount && <AddAccountModal />}
    </div>
  )
}
