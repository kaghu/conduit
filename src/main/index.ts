import { app, BrowserWindow, nativeImage } from 'electron'
import path from 'node:path'
import { registerIPC } from './ipc'
import { closeAllTerminals } from './terminal-manager'

let mainWindow: BrowserWindow | null = null

function getIconPath(file: string): string {
  return app.isPackaged
    ? path.join(process.resourcesPath, file)
    : path.join(__dirname, '../../resources', file)
}

function createWindow(): void {
  // Window icon for Windows/Linux; macOS ignores it.
  const icon = nativeImage.createFromPath(getIconPath('icon-foreground.png'))

  // A packaged macOS app shows its Liquid Glass icon from the bundle (resources/icon.icon);
  // setting a PNG here would replace it. Only the dev build, which runs inside the stock
  // Electron.app, needs a Dock icon set at runtime.
  if (process.platform === 'darwin' && !app.isPackaged) {
    app.dock?.setIcon(nativeImage.createFromPath(getIconPath('icon-transparent.png')))
  }

  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 800,
    minHeight: 500,
    titleBarStyle: 'hiddenInset',
    backgroundColor: '#0f0f0f',
    icon,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false // required for node-pty IPC
    }
  })

  registerIPC(mainWindow)

  // In dev, load from vite dev server; in production, load the built file
  if (process.env.ELECTRON_RENDERER_URL) {
    mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'))
  }

  if (!app.isPackaged) {
    mainWindow.webContents.openDevTools()
  }

  mainWindow.on('closed', () => {
    mainWindow = null
  })
}

app.whenReady().then(() => {
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow()
    }
  })
})

app.on('window-all-closed', () => {
  closeAllTerminals()
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('before-quit', () => {
  closeAllTerminals()
})
