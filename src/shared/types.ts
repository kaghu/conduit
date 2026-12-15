export interface Account {
  id: string
  alias: string
  color: string
  authMethod: 'email' | 'google'
  authStatus: 'pending' | 'authenticated'
  workspaceDir: string
  createdAt: string
}

export type CreateAccountData = Omit<Account, 'id' | 'createdAt' | 'authStatus' | 'workspaceDir'> & {
  workspaceDir?: string
}

export interface TerminalTab {
  id: string
  accountId: string
  title: string
  createdAt: string
}

export interface AppConfig {
  accounts: Account[]
  activeAccountId: string | null
  ui: {
    sidebarWidth: number
    theme: 'dark' | 'light'
  }
}

export type Platform = 'darwin' | 'win32' | 'linux'

export interface MenuState {
  accounts: Pick<Account, 'id' | 'alias'>[]
  activeAccountId: string | null
}

export type MenuAction =
  | { type: 'select-account'; accountId: string }
  | { type: 'add-account' }
  | { type: 'sign-out'; accountId: string }

export interface ConduitAPI {
  menu: {
    sync: (state: MenuState) => void
    onAction: (callback: (action: MenuAction) => void) => () => void
  }
  app: {
    getPlatform: () => Promise<Platform>
  }
  account: {
    list: () => Promise<Account[]>
    create: (data: CreateAccountData) => Promise<Account>
    update: (id: string, data: Partial<Pick<Account, 'alias' | 'color' | 'workspaceDir'>>) => Promise<Account>
    delete: (id: string) => Promise<void>
    startAuth: (accountId: string) => Promise<string>
    logout: (accountId: string) => Promise<Account>
    getEmail: (accountId: string) => Promise<string | null>
    onAuthenticated: (callback: (account: Account) => void) => () => void
  }
  dialog: {
    pickDirectory: (defaultPath?: string) => Promise<string | null>
  }
  terminal: {
    /** `resumeSessionId` opens `claude --resume <id>` instead of a fresh session. */
    create: (accountId: string, cwd?: string, resumeSessionId?: string) => Promise<string>
    write: (terminalId: string, data: string) => void
    resize: (terminalId: string, cols: number, rows: number) => void
    close: (terminalId: string) => void
    onData: (callback: (terminalId: string, data: string) => void) => () => void
    onExit: (callback: (terminalId: string, code: number) => void) => () => void
  }
  plan: {
    /** Plans owned by one account — plans never cross accounts. */
    list: (accountId: string) => Promise<PlanSummary[]>
    get: (planId: string) => Promise<Plan | null>
    create: (data: Pick<Plan, 'title' | 'accountId' | 'workdir'>) => Promise<Plan>
    save: (plan: Plan) => Promise<Plan>
    delete: (planId: string) => Promise<void>
  }
  planner: {
    /** Sends a chat turn. `generate` asks the agent to emit the structured plan. */
    send: (planId: string, text: string, generate: boolean) => Promise<void>
    cancel: (planId: string) => void
    onEvent: (callback: (event: PlannerEvent) => void) => () => void
  }
  run: {
    start: (planId: string) => Promise<void>
    stop: (planId: string) => void
    log: (planId: string, itemId: string) => Promise<StreamEvent[]>
    onEvent: (callback: (event: RunEvent) => void) => () => void
  }
}

declare global {
  interface Window {
    conduit: ConduitAPI
  }
}

// ---------------------------------------------------------------------------
// Planner / execution (Milestone 1)
// ---------------------------------------------------------------------------

export type AppView = 'planner' | 'terminals'

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant' | 'error'
  text: string
  createdAt: string
}

export interface Ticket {
  id: string
  title: string
  description: string
  acceptance?: string[]
  files?: string[]
  /** Ticket ids this one depends on — unused in M1, reserved for parallel lanes. */
  dependsOn?: string[]
}

export interface Phase {
  id: string
  title: string
  summary?: string
  tickets: Ticket[]
}

export type InstructionKind = 'review' | 'security' | 'compact' | 'clear' | 'test' | 'custom'

export type ExecStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled'

export interface ExecItem {
  id: string
  kind: 'ticket' | 'instruction'
  ticketId?: string
  instruction?: InstructionKind
  /** Extra user instructions appended to the prompt (or the whole prompt for 'custom'). */
  extraPrompt?: string
  status: ExecStatus
  sessionId?: string
  startedAt?: string
  endedAt?: string
  costUsd?: number
  error?: string
}

export interface Run {
  id: string
  status: 'idle' | 'running' | 'done' | 'failed' | 'cancelled'
  items: ExecItem[]
  /** Session the next item resumes; cleared by a 'clear' instruction. */
  currentSessionId?: string
}

export interface Plan {
  id: string
  title: string
  accountId: string
  workdir: string
  model?: string
  plannerSessionId?: string
  messages: ChatMessage[]
  phases: Phase[]
  run: Run
  createdAt: string
  updatedAt: string
}

export type PlanSummary = Pick<Plan, 'id' | 'title' | 'accountId' | 'workdir' | 'updatedAt'>

/** Simplified view of one Claude stream-json line, shared by planner and runs. */
export type StreamEvent =
  | { type: 'text'; text: string }
  | { type: 'tool'; name: string; summary: string }
  | { type: 'tool-result'; summary: string; isError: boolean }
  | { type: 'system'; text: string }
  | { type: 'result'; isError: boolean; text: string; costUsd?: number; sessionId?: string }
  | { type: 'stderr'; text: string }

export type PlannerEvent =
  | { planId: string; kind: 'stream'; event: StreamEvent }
  | { planId: string; kind: 'plan'; plan: Plan }
  | { planId: string; kind: 'done'; plan: Plan }
  | { planId: string; kind: 'error'; message: string; plan?: Plan }

export type RunEvent =
  | { planId: string; kind: 'item-event'; itemId: string; event: StreamEvent }
  | { planId: string; kind: 'run'; run: Run }
