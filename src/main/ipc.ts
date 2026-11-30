import { ipcMain, BrowserWindow, dialog } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import type { MenuState, Plan, PlannerEvent, Platform, RunEvent } from '../shared/types'
import { createPlan, deletePlan, getPlan, listPlans, recoverInterruptedRuns, updatePlan } from './plan-store'
import { cancelPlanner, sendPlannerMessage } from './planner-agent'
import { isRunActive, readItemLog, startRun, stopRun } from './run-manager'
import { buildAppMenu } from './menu'
import {
  listAccounts,
  createAccount,
  updateAccount,
  deleteAccount,
  markAccountAuthenticated,
  logoutAccount,
  getAccountConfigDir,
  getAccountEmail
} from './account-manager'
import {
  createTerminal,
  createAuthTerminal,
  writeTerminal,
  resizeTerminal,
  closeTerminal,
  setOnData,
  setOnExit
} from './terminal-manager'

const CLAUDE_JSON = '.claude.json'

function isAuthenticated(configDir: string): boolean {
  const filePath = path.join(configDir, CLAUDE_JSON)
  if (!fs.existsSync(filePath)) return false
  try {
    const data = JSON.parse(fs.readFileSync(filePath, 'utf-8'))
    return !!data.oauthAccount
  } catch {
    return false
  }
}

export function registerIPC(mainWindow: BrowserWindow): void {
  buildAppMenu(mainWindow, { accounts: [], activeAccountId: null })
  ipcMain.on('menu:sync', (_e, state: MenuState) => buildAppMenu(mainWindow, state))

  ipcMain.handle('app:get-platform', (): Platform => {
    const platform = process.platform
    if (platform === 'darwin' || platform === 'win32' || platform === 'linux') {
      return platform
    }
    return 'linux'
  })

  ipcMain.handle('account:list', () => listAccounts())
  ipcMain.handle('account:create', (_e, data) => createAccount(data))
  ipcMain.handle('account:update', (_e, id: string, data) => updateAccount(id, data))
  // An account owns its plans and runs; they go with it.
  ipcMain.handle('account:delete', async (_e, id: string) => {
    for (const plan of await listPlans(id)) {
      cancelPlanner(plan.id)
      stopRun(plan.id)
      await deletePlan(plan.id)
    }
    deleteAccount(id)
  })
  ipcMain.handle('account:logout', (_e, id: string) => logoutAccount(id))
  ipcMain.handle('account:email', (_e, id: string) => getAccountEmail(id))

  ipcMain.handle('account:start-auth', (_e, accountId: string) => {
    const configDir = getAccountConfigDir(accountId)
    const terminalId = createAuthTerminal(accountId)
    let finished = false

    function finish() {
      if (finished) return
      finished = true
      clearInterval(interval)
      try {
        watcher.close()
      } catch {
        // watcher may already be closed
      }
      const account = markAccountAuthenticated(accountId)
      mainWindow.webContents.send('account:authenticated', account)
    }

    const interval = setInterval(() => {
      if (isAuthenticated(configDir)) finish()
    }, 1000)

    const watcher = fs.watch(configDir, { recursive: true }, () => {
      if (isAuthenticated(configDir)) finish()
    })

    return terminalId
  })

  ipcMain.handle('dialog:pick-directory', async (_e, defaultPath?: string) => {
    const result = await dialog.showOpenDialog(mainWindow, {
      properties: ['openDirectory', 'createDirectory'],
      ...(typeof defaultPath === 'string' ? { defaultPath } : {})
    })
    if (result.canceled || result.filePaths.length === 0) return null
    return result.filePaths[0]
  })

  ipcMain.handle('terminal:create', (_e, accountId: string, cwd?: string, resume?: string) => {
    return createTerminal(
      accountId,
      typeof cwd === 'string' ? cwd : undefined,
      typeof resume === 'string' ? resume : undefined
    )
  })

  ipcMain.on('terminal:write', (_e, terminalId: string, data: string) => {
    writeTerminal(terminalId, data)
  })

  ipcMain.on('terminal:resize', (_e, terminalId: string, cols: number, rows: number) => {
    resizeTerminal(terminalId, cols, rows)
  })

  ipcMain.on('terminal:close', (_e, terminalId: string) => {
    closeTerminal(terminalId)
  })

  registerPlannerIPC(mainWindow)

  setOnData((terminalId, data) => {
    mainWindow.webContents.send('terminal:data', terminalId, data)
  })

  setOnExit((terminalId, code) => {
    mainWindow.webContents.send('terminal:exit', terminalId, code)
  })
}

function registerPlannerIPC(mainWindow: BrowserWindow): void {
  void recoverInterruptedRuns()
  const emitPlanner = (e: PlannerEvent) => mainWindow.webContents.send('planner:event', e)
  const emitRun = (e: RunEvent) => mainWindow.webContents.send('run:event', e)

  ipcMain.handle('plan:list', (_e, accountId: string) => listPlans(String(accountId)))
  ipcMain.handle('plan:get', (_e, planId: string) => getPlan(planId))
  ipcMain.handle('plan:create', (_e, data: Pick<Plan, 'title' | 'accountId' | 'workdir'>) => {
    if (!listAccounts().some((a) => a.id === data.accountId)) throw new Error('Unknown account')
    return createPlan({ title: String(data.title), accountId: data.accountId, workdir: String(data.workdir) })
  })
  // The renderer owns editable fields only; chat history, sessions and run
  // bookkeeping are owned by the planner agent and run manager. accountId is
  // fixed at creation so a plan can never run on another account's credits.
  ipcMain.handle('plan:save', (_e, incoming: Plan) =>
    updatePlan(incoming.id, (p) => {
      p.title = incoming.title
      p.workdir = incoming.workdir
      p.model = incoming.model || undefined
      p.phases = incoming.phases
      if (!isRunActive(p.id)) p.run.items = incoming.run.items
    })
  )
  ipcMain.handle('plan:delete', (_e, planId: string) => {
    cancelPlanner(planId)
    stopRun(planId)
    return deletePlan(planId)
  })

  ipcMain.handle('planner:send', async (_e, planId: string, text: string, generate: boolean) => {
    try {
      await sendPlannerMessage(planId, String(text ?? ''), generate === true, emitPlanner)
    } catch (err) {
      emitPlanner({ planId, kind: 'error', message: (err as Error).message })
    }
  })
  ipcMain.on('planner:cancel', (_e, planId: string) => cancelPlanner(planId))

  ipcMain.handle('run:start', async (_e, planId: string) => {
    // Fire and forget: progress arrives via run:event.
    void startRun(planId, emitRun).catch(() => undefined)
  })
  ipcMain.on('run:stop', (_e, planId: string) => stopRun(planId))
  ipcMain.handle('run:log', (_e, planId: string, itemId: string) => readItemLog(planId, itemId))
}
