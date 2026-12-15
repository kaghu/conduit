import { contextBridge, ipcRenderer } from 'electron'
import type { ConduitAPI } from '../shared/types'

const api: ConduitAPI = {
  menu: {
    sync: (state) => ipcRenderer.send('menu:sync', state),
    onAction: (callback) => {
      const handler = (_e: Electron.IpcRendererEvent, action: Parameters<typeof callback>[0]) =>
        callback(action)
      ipcRenderer.on('menu:action', handler)
      return () => ipcRenderer.removeListener('menu:action', handler)
    }
  },
  app: {
    getPlatform: () => ipcRenderer.invoke('app:get-platform')
  },
  account: {
    list: () => ipcRenderer.invoke('account:list'),
    create: (data) => ipcRenderer.invoke('account:create', data),
    update: (id, data) => ipcRenderer.invoke('account:update', id, data),
    delete: (id) => ipcRenderer.invoke('account:delete', id),
    startAuth: (accountId) => ipcRenderer.invoke('account:start-auth', accountId),
    logout: (accountId) => ipcRenderer.invoke('account:logout', accountId),
    getEmail: (accountId) => ipcRenderer.invoke('account:email', accountId),
    onAuthenticated: (callback) => {
      const handler = (_e: Electron.IpcRendererEvent, account: Parameters<typeof callback>[0]) =>
        callback(account)
      ipcRenderer.on('account:authenticated', handler)
      return () => ipcRenderer.removeListener('account:authenticated', handler)
    }
  },
  dialog: {
    pickDirectory: (defaultPath) => ipcRenderer.invoke('dialog:pick-directory', defaultPath)
  },
  terminal: {
    create: (accountId, cwd, resumeSessionId) =>
      ipcRenderer.invoke('terminal:create', accountId, cwd, resumeSessionId),
    write: (terminalId, data) => ipcRenderer.send('terminal:write', terminalId, data),
    resize: (terminalId, cols, rows) =>
      ipcRenderer.send('terminal:resize', terminalId, cols, rows),
    close: (terminalId) => ipcRenderer.send('terminal:close', terminalId),
    onData: (callback) => {
      const handler = (_e: Electron.IpcRendererEvent, terminalId: string, data: string) =>
        callback(terminalId, data)
      ipcRenderer.on('terminal:data', handler)
      return () => ipcRenderer.removeListener('terminal:data', handler)
    },
    onExit: (callback) => {
      const handler = (_e: Electron.IpcRendererEvent, terminalId: string, code: number) =>
        callback(terminalId, code)
      ipcRenderer.on('terminal:exit', handler)
      return () => ipcRenderer.removeListener('terminal:exit', handler)
    }
  },
  plan: {
    list: (accountId) => ipcRenderer.invoke('plan:list', accountId),
    get: (planId) => ipcRenderer.invoke('plan:get', planId),
    create: (data) => ipcRenderer.invoke('plan:create', data),
    save: (plan) => ipcRenderer.invoke('plan:save', plan),
    delete: (planId) => ipcRenderer.invoke('plan:delete', planId)
  },
  planner: {
    send: (planId, text, generate) => ipcRenderer.invoke('planner:send', planId, text, generate),
    cancel: (planId) => ipcRenderer.send('planner:cancel', planId),
    onEvent: (callback) => {
      const handler = (_e: Electron.IpcRendererEvent, event: Parameters<typeof callback>[0]) =>
        callback(event)
      ipcRenderer.on('planner:event', handler)
      return () => ipcRenderer.removeListener('planner:event', handler)
    }
  },
  run: {
    start: (planId) => ipcRenderer.invoke('run:start', planId),
    stop: (planId) => ipcRenderer.send('run:stop', planId),
    log: (planId, itemId) => ipcRenderer.invoke('run:log', planId, itemId),
    onEvent: (callback) => {
      const handler = (_e: Electron.IpcRendererEvent, event: Parameters<typeof callback>[0]) =>
        callback(event)
      ipcRenderer.on('run:event', handler)
      return () => ipcRenderer.removeListener('run:event', handler)
    }
  }
}

contextBridge.exposeInMainWorld('conduit', api)
