import { app, dialog, Menu, ipcMain } from 'electron'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { writeFileSync, readdirSync, readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { checkAccountPicker } from '../tests/account-picker-layout.mjs'
const [, , dir, pass, entry] = process.argv
app.setPath('userData', dir)
dialog.showErrorBox = (_title, msg) => {
  console.error(msg)
  app.exit(1)
}
const timeout = setTimeout(() => app.exit(2), 19500)
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] })
const verifyBrowser = process.env.FREESOCIAL_CHECK_DSPHERE === '1' && pass === 'restart'
let browserReport
if (verifyBrowser) {
  const handle = ipcMain.handle.bind(ipcMain)
  ipcMain.handle = (channel, listener) =>
    handle(channel, async (event, ...args) => {
      const result = await listener(event, ...args)
      if (channel === 'social:call' && args[0]?.op === 'browser.check') {
        browserReport = { status: result.result?.status, count: result.result?.instances.length }
      }
      return result
    })
}
function command(accelerator) {
  const item = Menu.getApplicationMenu()
    .items.flatMap((m) => m.submenu?.items ?? [])
    .find((x) => x.accelerator === accelerator)
  assert(item)
  item.click()
}

app.on('browser-window-created', (_e, win) => {
  const wc = win.webContents
  let errors = 0
  wc.on('preload-error', () => {
    errors++
  })
  wc.on('console-message', (_, details) => {
    if (details.level === 'error') {
      errors++
      console.error(details.message.slice(0, 200))
    }
  })
  wc.once('did-finish-load', async () => {
    try {
      await new Promise((resolve) => setTimeout(resolve, 1200))
      assert.equal(errors, 0)
      assert(wc.getURL().startsWith('file:'))
      const prefs = wc.getLastWebPreferences()
      assert(prefs.sandbox && prefs.contextIsolation && !prefs.nodeIntegration)
      const db = new DatabaseSync(join(dir, 'workspace.sqlite'), { readOnly: true })
      assert.equal(db.prepare('SELECT count(*) n FROM brands').get().n, 1)
      const id = db.prepare("SELECT value FROM settings WHERE name='active'").get().value
      if (pass === 'first') writeFileSync(join(dir, 'id.txt'), id)
      else assert.equal(id, (await import('node:fs')).readFileSync(join(dir, 'id.txt'), 'utf8'))
      db.close()
      if (process.env.FREESOCIAL_INTERACTION) {
        const [w] = win.getContentSize()
        const click = async (x, y) => {
          for (const type of ['mouseDown', 'mouseUp'])
            wc.sendInputEvent({
              type,
              x: Math.round((w * x) / 1150),
              y: Math.round((y * 1440) / 1150),
              button: 'left',
              clickCount: 1
            })
          await wait(250)
        }
        const key = async (keyCode) => {
          wc.sendInputEvent({ type: 'keyDown', keyCode })
          wc.sendInputEvent({ type: 'keyUp', keyCode })
          await wait(100)
        }
        if (pass === 'first') {
          command('CmdOrCtrl+N')
          await wait(450)
          await wc.insertText('Coastal field notes')
          await key('Tab')
          await wc.insertText('第一班渡轮 · The first ferry')
          command('CmdOrCtrl+S')
          await wait(500)
          await key('Escape')
          await click(51, 184)
          await wait(230)
          await click(925, 120)
          await wait(200)
          // The media sheet focuses Headline, followed by Subtitle, ratios and palettes.
          for (let n = 0; n < 8; n++) await key('Tab')
          await key('Enter')
          await wait(700)
          // Reopen to start with a known focus after the asynchronous media write.
          await key('Escape')
          await click(925, 120)
          for (let n = 0; n < 9; n++) await key('Tab')
          await key('Enter')
          await wait(6200)
          await key('Escape')
          command('CmdOrCtrl+S')
          await wait(450)
        }
        if (pass === 'restart') {
          command('CmdOrCtrl+Shift+E')
          await wait(450)
          const folder = readdirSync(dir).find((f) => f.startsWith('FreeSocial-'))
          assert(folder, 'Missing export')
          assert.equal(
            readFileSync(join(dir, folder, 'post.md'), 'utf8'),
            '# Coastal field notes\n\n第一班渡轮 · The first ferry'
          )
          const files = readdirSync(join(dir, folder))
          assert(
            files.includes('media-1.png') && files.includes('media-2.webm'),
            'Missing media in ' + files
          )
          assert.equal(
            readFileSync(join(dir, folder, 'media-1.png'))
              .subarray(1, 4)
              .toString(),
            'PNG'
          )
          assert.equal(
            readFileSync(join(dir, folder, 'media-2.webm'))
              .subarray(0, 4)
              .toString('hex'),
            '1a45dfa3'
          )
          console.log('PASS cover and video files persisted')
          console.log('PASS native edit, save, close, restart and exported UTF-8 file')
          if (verifyBrowser) {
            for (let i = 0; !browserReport && i < 130; i++) await wait(100)
            assert.equal(browserReport?.status, 'online')
            assert(browserReport.count > 0)
            console.log('PASS production DSphere instance detection', browserReport.count)
          }
        }
      }
      assert.equal(errors, 0)
      const image = await wc.capturePage()
      assert(!image.isEmpty())
      if (!verifyBrowser && process.env.FREESOCIAL_SCREENSHOT)
        writeFileSync(
          process.env.FREESOCIAL_SCREENSHOT.replace('PASS', pass),
          image.resize({ width: 1150 }).toPNG()
        )
      if (pass === 'first' && !process.env.FREESOCIAL_INTERACTION) await checkAccountPicker(wc)
      clearTimeout(timeout)
      console.log('PASS', pass, 'sandboxed Electron window, preload, workspace readback')
      app.exit(0)
    } catch (e) {
      console.error(e)
      app.exit(1)
    }
  })
})
await import(pathToFileURL(entry).href)
