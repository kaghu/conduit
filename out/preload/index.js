"use strict";
const electron = require("electron");
const api = {
  menu: {
    sync: (state) => electron.ipcRenderer.send("menu:sync", state),
    onAction: (callback) => {
      const handler = (_e, action) => callback(action);
      electron.ipcRenderer.on("menu:action", handler);
      return () => electron.ipcRenderer.removeListener("menu:action", handler);
    }
  },
  app: {
    getPlatform: () => electron.ipcRenderer.invoke("app:get-platform")
  },
  account: {
    list: () => electron.ipcRenderer.invoke("account:list"),
    create: (data) => electron.ipcRenderer.invoke("account:create", data),
    update: (id, data) => electron.ipcRenderer.invoke("account:update", id, data),
    delete: (id) => electron.ipcRenderer.invoke("account:delete", id),
    startAuth: (accountId) => electron.ipcRenderer.invoke("account:start-auth", accountId),
    logout: (accountId) => electron.ipcRenderer.invoke("account:logout", accountId),
    getEmail: (accountId) => electron.ipcRenderer.invoke("account:email", accountId),
    onAuthenticated: (callback) => {
      const handler = (_e, account) => callback(account);
      electron.ipcRenderer.on("account:authenticated", handler);
      return () => electron.ipcRenderer.removeListener("account:authenticated", handler);
    }
  },
  dialog: {
    pickDirectory: (defaultPath) => electron.ipcRenderer.invoke("dialog:pick-directory", defaultPath)
  },
  terminal: {
    create: (accountId, cwd, resumeSessionId) => electron.ipcRenderer.invoke("terminal:create", accountId, cwd, resumeSessionId),
    write: (terminalId, data) => electron.ipcRenderer.send("terminal:write", terminalId, data),
    resize: (terminalId, cols, rows) => electron.ipcRenderer.send("terminal:resize", terminalId, cols, rows),
    close: (terminalId) => electron.ipcRenderer.send("terminal:close", terminalId),
    onData: (callback) => {
      const handler = (_e, terminalId, data) => callback(terminalId, data);
      electron.ipcRenderer.on("terminal:data", handler);
      return () => electron.ipcRenderer.removeListener("terminal:data", handler);
    },
    onExit: (callback) => {
      const handler = (_e, terminalId, code) => callback(terminalId, code);
      electron.ipcRenderer.on("terminal:exit", handler);
      return () => electron.ipcRenderer.removeListener("terminal:exit", handler);
    }
  },
  plan: {
    list: (accountId) => electron.ipcRenderer.invoke("plan:list", accountId),
    get: (planId) => electron.ipcRenderer.invoke("plan:get", planId),
    create: (data) => electron.ipcRenderer.invoke("plan:create", data),
    save: (plan) => electron.ipcRenderer.invoke("plan:save", plan),
    delete: (planId) => electron.ipcRenderer.invoke("plan:delete", planId)
  },
  planner: {
    send: (planId, text, generate) => electron.ipcRenderer.invoke("planner:send", planId, text, generate),
    cancel: (planId) => electron.ipcRenderer.send("planner:cancel", planId),
    onEvent: (callback) => {
      const handler = (_e, event) => callback(event);
      electron.ipcRenderer.on("planner:event", handler);
      return () => electron.ipcRenderer.removeListener("planner:event", handler);
    }
  },
  run: {
    start: (planId) => electron.ipcRenderer.invoke("run:start", planId),
    stop: (planId) => electron.ipcRenderer.send("run:stop", planId),
    log: (planId, itemId) => electron.ipcRenderer.invoke("run:log", planId, itemId),
    onEvent: (callback) => {
      const handler = (_e, event) => callback(event);
      electron.ipcRenderer.on("run:event", handler);
      return () => electron.ipcRenderer.removeListener("run:event", handler);
    }
  }
};
electron.contextBridge.exposeInMainWorld("conduit", api);
