import { recoverInterrupted } from '../features/operations/pilot'
import { startDiagnostics } from './diagnostics'
import { traceEvent, traceError, traceSpan } from './runtime/core/trace'
import { agentPaths } from '../features/setup'
import { siteFor } from '../features/social'
import { runAgent } from '../features/setup/launch'
import { formatApprovalPrompt, formatProviderConfirmPrompt, formatWorkConfirmPrompt } from './confirm'
import {
  nativeImage,
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  Tray,
  safeStorage,
  session,
  shell
} from 'electron'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { openDb, pref, Issue, transaction } from './runtime/core/storage'
import { Runtime } from './runtime/core/dispatch'
import { Scheduler } from './runtime/core/scheduler'
import {
  detect,
  launchBrowser,
  workRequest,
  browserSession,
  closeConnector
} from '../features/setup/connector'
import type { ConfirmPrompt, Event } from '../shared/types'
const here = fileURLToPath(new URL('.', import.meta.url))
const appIconPath = join(here, '../../build/icon.png')
const dev = app.isPackaged ? undefined : process.env.ELECTRON_RENDERER_URL
const page = join(here, '../renderer/index.html')
let win: BrowserWindow | null = null
let tray: Tray | null = null
let runtime: Runtime
let scheduler: Scheduler
let dirty = false
let quitting = false
let quitAfterSave = false
const pendingConfirms = new Map<string, (accepted: boolean) => void>()
function cancelPendingConfirms() {
  for (const resolve of pendingConfirms.values()) resolve(false)
  pendingConfirms.clear()
}
function requestConfirm(prompt: ConfirmPrompt): Promise<boolean> {
  if (!win || win.isDestroyed()) return Promise.resolve(false)
  if (win.isMinimized()) win.restore()
  if (!win.isVisible()) win.show()
  const id = randomUUID()
  return new Promise<boolean>((resolve) => {
    pendingConfirms.set(id, resolve)
    send({ type: 'confirm', id, prompt })
  })
}
function send(event: Event) {
  if (win && !win.isDestroyed()) win.webContents.send('social:event', event)
}
function zh() {
  return runtime.state.locale === 'zh-CN'
}
function trayEnabled() {
  return pref(runtime.state.db, 'tray_mode') === '1'
}
function syncTray() {
  if (!trayEnabled()) {
    if (tray) {
      tray.destroy()
      tray = null
    }
    return
  }
  if (!tray) {
    const icon = nativeImage.createFromPath(appIconPath).resize({ width: 18, height: 18 })
    tray = new Tray(icon)
    tray.setToolTip('FreeSocial')
    tray.on('click', () => {
      if (win && !win.isDestroyed()) {
        win.show()
        win.focus()
      }
    })
  }
  const activeCount = runtime.queue.list().length
  const paused = scheduler.isPaused()
  tray.setContextMenu(
    Menu.buildFromTemplate([
      {
        label: zh() ? '打开 FreeSocial' : 'Open FreeSocial',
        click: () => {
          if (win && !win.isDestroyed()) {
            win.show()
            win.focus()
          }
        }
      },
      {
        label: zh() ? `后台任务：${activeCount} 运行中` : `Background jobs: ${activeCount} active`,
        enabled: false
      },
      {
        label: paused
          ? zh()
            ? '恢复定时调度'
            : 'Resume background schedules'
          : zh()
            ? '暂停定时调度'
            : 'Pause background schedules',
        click: () => {
          scheduler.setPaused(!paused)
          syncTray()
        }
      },
      { type: 'separator' },
      {
        label: zh() ? '退出 FreeSocial' : 'Quit FreeSocial',
        click: () => {
          quitting = true
          app.quit()
        }
      }
    ])
  )
}
function menu() {
  const command = (name: Extract<Event, { type: 'menu' }>['command']) => () =>
    send({ type: 'menu', command: name })
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(process.platform === 'darwin' ? [{ role: 'appMenu' as const }] : []),
      {
        label: zh() ? '文件' : 'File',
        submenu: [
          {
            label: zh() ? '新建发布任务' : 'Queue post',
            accelerator: 'CmdOrCtrl+N',
            click: command('new')
          },
          { label: zh() ? '保存' : 'Save', accelerator: 'CmdOrCtrl+S', click: command('save') },
          {
            label: zh() ? '发布队列' : 'Publish Queue',
            accelerator: 'CmdOrCtrl+Enter',
            click: command('review')
          },
          {
            label: zh() ? '导出…' : 'Export…',
            accelerator: 'CmdOrCtrl+Shift+E',
            click: command('export')
          },
          { type: 'separator' },
          {
            label: zh() ? '设置…' : 'Settings…',
            accelerator: 'CmdOrCtrl+,',
            click: command('settings')
          },
          { role: 'close' }
        ]
      },
      { role: 'editMenu', label: zh() ? '编辑' : 'Edit' },
      {
        label: zh() ? '显示' : 'View',
        submenu: [
          { role: 'resetZoom' },
          { role: 'zoomIn' },
          { role: 'zoomOut' },
          { role: 'togglefullscreen' },
          { label: zh() ? 'English' : '简体中文', click: command('locale') }
        ]
      },
      { role: 'windowMenu', label: zh() ? '窗口' : 'Window' }
    ])
  )
}
function trusted(e: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent) {
  if (!win || e.sender !== win.webContents || e.senderFrame !== win.webContents.mainFrame) return false
  const url = new URL(e.senderFrame.url)
  return dev
    ? url.origin === new URL(dev).origin
    : url.protocol === 'file:' && fileURLToPath(url) === page
}
const started = Date.now()
const owner = app.requestSingleInstanceLock()
if (!owner) app.exit(0)
app
  .whenReady()
  .then(() => {
    if (!owner) return
    if (process.platform === 'darwin' && app.dock) {
      const dockIcon = nativeImage.createFromPath(appIconPath)
      if (!dockIcon.isEmpty()) app.dock.setIcon(dockIcon)
    }
    const dir = app.getPath('userData')
    const stopDiagnostics = startDiagnostics(dir, app.isPackaged, __BUILD__)
    traceEvent('app.owner', Date.now() - started)
    app.once('quit', () => {
      traceEvent('app.quit')
      stopDiagnostics()
    })
    mkdirSync(join(dir, 'vault'), { recursive: true, mode: 0o700 })
    const db = openDb(join(dir, 'workspace.sqlite'))
    transaction(db, () => recoverInterrupted(db))
    traceEvent('database.open')
    const keyFile = (id: string) => join(dir, 'vault', id + '.bin')
    function create() {
      dirty = false
      const w = (win = new BrowserWindow({
        width: 1280,
        height: 860,
        minWidth: 920,
        minHeight: 640,
        title: 'FreeSocial',
        icon: appIconPath,
        ...(process.platform === 'darwin'
          ? { titleBarStyle: 'hiddenInset' as const, trafficLightPosition: { x: 16, y: 16 } }
          : {}),
        backgroundColor: '#ffffff',
        show: false,
        webPreferences: {
          preload: join(here, '../preload/index.cjs'),
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
          webSecurity: true,
          devTools: !app.isPackaged
        }
      }))
      runtime = new Runtime(
        db,
        {
          site: siteFor,
          work: workRequest,
          session: browserSession,
          accountOpenProgress: send,
          accountSyncPreview: send,
          agentPaths,
          planAgent: (...args) => traceSpan('agent.run', () => runAgent(...args)),
          approve: (a) => requestConfirm(formatApprovalPrompt(a, runtime.state.locale)),
          confirmWork: (value, platform) =>
            requestConfirm(formatWorkConfirmPrompt(value, platform, runtime.state.locale)),
          selectFolder: async () =>
            (await dialog.showOpenDialog(w, { properties: ['openDirectory', 'createDirectory'] }))
              .filePaths[0],
          decodeImage: (bytes) => nativeImage.createFromBuffer(bytes).getSize(),
          selectMedia: async () =>
            (
              await dialog.showOpenDialog(w, {
                properties: ['openFile'],
                filters: [
                  {
                    name: zh() ? '图片与视频' : 'Images and videos',
                    extensions: ['png', 'jpg', 'jpeg', 'webp', 'mp4', 'mov', 'webm']
                  }
                ]
              })
            ).filePaths[0],
          selectChatFiles: async () =>
            (await dialog.showOpenDialog(w, { properties: ['openFile', 'multiSelections'] })).filePaths,
          sessionsDir: join(dir, 'sessions'),
          openPath: async (p) => {
            await shell.openPath(p)
          },
          saveSecret: (id, key) => {
            try {
              if (!safeStorage.isEncryptionAvailable() || process.platform === 'linux') throw new Error()
              writeFileSync(keyFile(id), safeStorage.encryptString(key), { flag: 'wx', mode: 0o600 })
            } catch {
              throw new Issue('vault')
            }
          },
          readSecret: (id) => {
            try {
              return safeStorage.decryptString(readFileSync(keyFile(id)))
            } catch {
              throw new Issue('vault')
            }
          },
          deleteSecret: (id) => rmSync(keyFile(id), { force: true }),
          detect,
          launchBrowser,
          confirm: (action, host, model) =>
            requestConfirm(formatProviderConfirmPrompt(action, host, model, runtime.state.locale))
        },
        (brand) => send({ type: 'changed', brand }),
        app.getLocale().startsWith('zh') ? 'zh-CN' : 'en',
        (jobs) => {
          send({ type: 'jobs', jobs })
          if (trayEnabled()) syncTray()
        }
      )
      scheduler = new Scheduler(db, async (brand) => {
        const res = await runtime.dispatchForBrand(brand, 'social.due', { brand })
        return res.ok && res.result === true
      })
      runtime.state.schedulesPaused = () => scheduler.isPaused()
      scheduler.start()
      syncTray()
      menu()
      w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
      w.webContents.on('will-navigate', (e) => e.preventDefault())
      w.on('close', (e) => {
        if (!quitting && trayEnabled()) {
          e.preventDefault()
          w.hide()
          return
        }
        if (!dirty) return
        e.preventDefault()
        const answer = dialog.showMessageBoxSync(w, {
          type: 'warning',
          message: zh() ? '有未保存的更改' : 'Unsaved draft changes',
          buttons: zh() ? ['取消', '保存并关闭', '放弃更改'] : ['Cancel', 'Save and close', 'Discard'],
          defaultId: 1,
          cancelId: 0
        })
        quitAfterSave = quitting && answer === 1
        if (answer !== 2) quitting = false
        if (answer === 1) send({ type: 'menu', command: 'close' })
        if (answer === 2) {
          dirty = false
          if (quitting) setImmediate(() => app.quit())
          else w.close()
        }
      })
      w.once('closed', () => {
        cancelPendingConfirms()
        scheduler.stop()
        runtime.dispose()
        win = null
      })
      w.webContents.on('did-fail-load', (_, code, _description, _url, mainFrame) => {
        if (mainFrame) traceEvent('renderer.load-failed', code)
      })
      w.webContents.on('preload-error', () => traceEvent('renderer.preload-failed'))
      w.webContents.on('render-process-gone', (_, details) => {
        cancelPendingConfirms()
        traceEvent('renderer.gone', details.exitCode)
      })
      w.webContents.on('console-message', (details) => {
        if (details.level === 'error') traceEvent('renderer.error')
      })
      w.on('unresponsive', () => traceEvent('renderer.unresponsive'))
      w.on('responsive', () => traceEvent('renderer.responsive'))
      w.once('ready-to-show', () => {
        traceEvent('renderer.ready')
        w.show()
      })
      if (dev) void w.loadURL(dev)
      else void w.loadFile(page)
    }
    session.defaultSession.setPermissionRequestHandler((_wc, _p, done) => done(false))
    session.defaultSession.setPermissionCheckHandler(() => false)
    ipcMain.handle('social:call', async (e, req) => {
      if (!trusted(e)) {
        traceEvent('ipc.rejected')
        return { ok: false, error: 'forbidden' }
      }
      const old = runtime.state.locale
      const oldTray = trayEnabled()
      const reply = await runtime.dispatch(req)
      if (old !== runtime.state.locale) menu()
      if (old !== runtime.state.locale || oldTray !== trayEnabled()) syncTray()
      return reply
    })
    ipcMain.on('social:confirm-reply', (e, id, accepted) => {
      if (!trusted(e) || typeof id !== 'string') return
      const resolve = pendingConfirms.get(id)
      if (!resolve) return
      pendingConfirms.delete(id)
      resolve(accepted === true)
    })
    ipcMain.on('social:cancel', (e, jobId) => {
      if (trusted(e)) runtime.cancel(typeof jobId === 'string' ? jobId : undefined)
    })
    ipcMain.on('social:dirty', (e, flag) => {
      if (trusted(e)) dirty = flag === true
    })
    ipcMain.on('social:close', (e) => {
      if (trusted(e) && !dirty) {
        if (quitAfterSave) app.quit()
        else win?.close()
      }
    })
    let draining = false
    app.on('before-quit', () => {
      quitting = true
    })
    app.on('will-quit', (event) => {
      event.preventDefault()
      if (draining) return
      draining = true
      const start = Date.now()
      scheduler.stop()
      cancelPendingConfirms()
      runtime.dispose()
      tray?.destroy()
      tray = null
      let finished = false
      const finish = () => {
        if (finished) return
        finished = true
        traceEvent('app.drain', Date.now() - start)
        try {
          db.close()
        } finally {
          app.exit(0)
        }
      }
      const timeout = setTimeout(finish, 3500)
      void Promise.allSettled([runtime.drain(), closeConnector()]).then(() => {
        clearTimeout(timeout)
        finish()
      })
    })
    const focusOwner = () => {
      if (quitting) return
      if (!win) create()
      else {
        if (win.isMinimized()) win.restore()
        win.show()
        win.focus()
      }
    }
    app.on('second-instance', focusOwner)
    app.on('activate', focusOwner)
    create()
  })
  .catch((error) => {
    traceError('app.startup-failed', error)
    dialog.showErrorBox(
      'FreeSocial',
      'Unable to open the local workspace. Check storage and database compatibility.'
    )
    app.quit()
  })
app.on('window-all-closed', () => {
  if (!quitting && runtime && process.platform !== 'darwin' && !trayEnabled()) app.quit()
})
