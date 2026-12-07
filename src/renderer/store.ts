import { create } from 'zustand'
import type {
  Account,
  AppView,
  Plan,
  PlanSummary,
  StreamEvent,
  TerminalTab
} from '../shared/types'
import { DEFAULT_TICKET_FILTER, type TicketFilter } from './lib/ticket-filter'

export type ResizablePanel = 'sidebar' | 'execution'
/** Widths in px; null means the default from the design tokens. */
type PanelWidths = Record<ResizablePanel, number | null>

const PANEL_WIDTHS_KEY = 'conduit.panelWidths'

function loadPanelWidths(): PanelWidths {
  const widths: PanelWidths = { sidebar: null, execution: null }
  try {
    const saved = JSON.parse(localStorage.getItem(PANEL_WIDTHS_KEY) ?? '{}')
    if (typeof saved?.sidebar === 'number') widths.sidebar = saved.sidebar
    if (typeof saved?.execution === 'number') widths.execution = saved.execution
  } catch {
    // Corrupt preference: fall back to the defaults.
  }
  return widths
}

interface AppState {
  // Accounts
  accounts: Account[]
  activeAccountId: string | null
  setAccounts: (accounts: Account[]) => void
  addAccount: (account: Account) => void
  removeAccount: (id: string) => void
  setActiveAccount: (id: string) => void
  updateAccount: (id: string, data: Partial<Pick<Account, 'alias' | 'color'>>) => void

  // Terminals (per account)
  tabs: Record<string, TerminalTab[]>
  activeTabId: Record<string, string>
  addTab: (accountId: string, tab: TerminalTab) => void
  closeTab: (accountId: string, tabId: string) => void
  setActiveTab: (accountId: string, tabId: string) => void

  // UI
  showAddAccount: boolean
  setShowAddAccount: (show: boolean) => void
  view: AppView
  setView: (view: AppView) => void
  panelWidths: PanelWidths
  setPanelWidth: (panel: ResizablePanel, width: number | null) => void

  // Planner
  plans: PlanSummary[]
  setPlans: (plans: PlanSummary[]) => void
  activePlan: Plan | null
  /** Replace the active plan (from main) and refresh its sidebar summary. */
  setActivePlan: (plan: Plan | null) => void
  /** Planner turn in flight, keyed by plan id; holds the live stream of that turn. */
  plannerStream: Record<string, StreamEvent[] | undefined>
  appendPlannerStream: (planId: string, event: StreamEvent) => void
  setPlannerBusy: (planId: string, busy: boolean) => void
  /** Live run output per exec item id (current session only; full log lives on disk). */
  itemStream: Record<string, StreamEvent[]>
  appendItemStream: (itemId: string, event: StreamEvent) => void
  resetItemStream: (itemId: string) => void
  /** Which tickets the plan canvas shows. */
  ticketFilter: TicketFilter
  setTicketFilter: (patch: Partial<TicketFilter>) => void
}

function toSummary({ id, title, accountId, workdir, updatedAt }: Plan): PlanSummary {
  return { id, title, accountId, workdir, updatedAt }
}

export const useAppStore = create<AppState>((set) => ({
  // Accounts
  accounts: [],
  activeAccountId: null,
  setAccounts: (accounts) => set({ accounts }),
  addAccount: (account) =>
    set((state) => ({
      accounts: [...state.accounts, account],
      activeAccountId: state.activeAccountId ?? account.id,
      tabs: { ...state.tabs, [account.id]: [] },
      activeTabId: { ...state.activeTabId, [account.id]: '' }
    })),
  removeAccount: (id) =>
    set((state) => {
      const accounts = state.accounts.filter((a) => a.id !== id)
      const { [id]: _tabs, ...tabs } = state.tabs
      const { [id]: _activeTab, ...activeTabId } = state.activeTabId
      const activeAccountId =
        state.activeAccountId === id ? (accounts[0]?.id ?? null) : state.activeAccountId
      const switched = activeAccountId !== state.activeAccountId
      return {
        accounts,
        tabs,
        activeTabId,
        activeAccountId,
        // Plans belong to one account: switching away clears them from view.
        ...(switched ? { plans: [], activePlan: null } : {})
      }
    }),
  // Each account has its own planner, terminals and execution boards.
  setActiveAccount: (id) =>
    set((state) =>
      state.activeAccountId === id
        ? {}
        : {
            activeAccountId: id,
            plans: [],
            activePlan: state.activePlan?.accountId === id ? state.activePlan : null
          }
    ),
  updateAccount: (id, data) =>
    set((state) => ({
      accounts: state.accounts.map((a) => (a.id === id ? { ...a, ...data } : a))
    })),

  // Terminals
  tabs: {},
  activeTabId: {},
  addTab: (accountId, tab) =>
    set((state) => ({
      tabs: {
        ...state.tabs,
        [accountId]: [...(state.tabs[accountId] ?? []), tab]
      },
      activeTabId: {
        ...state.activeTabId,
        [accountId]: tab.id
      }
    })),
  closeTab: (accountId, tabId) =>
    set((state) => {
      const currentTabs = state.tabs[accountId]?.filter((t) => t.id !== tabId) ?? []
      const wasActive = state.activeTabId[accountId] === tabId
      return {
        tabs: { ...state.tabs, [accountId]: currentTabs },
        activeTabId: {
          ...state.activeTabId,
          [accountId]: wasActive
            ? (currentTabs[currentTabs.length - 1]?.id ?? '')
            : (state.activeTabId[accountId] ?? '')
        }
      }
    }),
  setActiveTab: (accountId, tabId) =>
    set((state) => ({
      activeTabId: { ...state.activeTabId, [accountId]: tabId }
    })),

  // UI
  showAddAccount: false,
  setShowAddAccount: (show) => set({ showAddAccount: show }),
  view: 'planner',
  setView: (view) => set({ view }),
  panelWidths: loadPanelWidths(),
  setPanelWidth: (panel, width) =>
    set((state) => {
      const panelWidths = { ...state.panelWidths, [panel]: width }
      localStorage.setItem(PANEL_WIDTHS_KEY, JSON.stringify(panelWidths))
      return { panelWidths }
    }),

  // Planner
  plans: [],
  setPlans: (plans) => set({ plans }),
  activePlan: null,
  setActivePlan: (plan) =>
    set((state) => {
      if (!plan) return { activePlan: null }
      // Never surface another account's plan (e.g. a late IPC reply after switching).
      if (plan.accountId !== state.activeAccountId) return {}
      const exists = state.plans.some((p) => p.id === plan.id)
      const summary = toSummary(plan)
      return {
        activePlan: plan,
        plans: exists
          ? state.plans.map((p) => (p.id === plan.id ? summary : p))
          : [summary, ...state.plans]
      }
    }),
  plannerStream: {},
  appendPlannerStream: (planId, event) =>
    set((state) => ({
      plannerStream: {
        ...state.plannerStream,
        [planId]: [...(state.plannerStream[planId] ?? []), event]
      }
    })),
  setPlannerBusy: (planId, busy) =>
    set((state) => ({
      plannerStream: { ...state.plannerStream, [planId]: busy ? [] : undefined }
    })),
  ticketFilter: DEFAULT_TICKET_FILTER,
  setTicketFilter: (patch) => set((state) => ({ ticketFilter: { ...state.ticketFilter, ...patch } })),
  itemStream: {},
  appendItemStream: (itemId, event) =>
    set((state) => ({
      itemStream: { ...state.itemStream, [itemId]: [...(state.itemStream[itemId] ?? []), event] }
    })),
  resetItemStream: (itemId) =>
    set((state) => ({ itemStream: { ...state.itemStream, [itemId]: [] } }))
}))
