import { app, dialog, ipcMain } from 'electron'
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
        // Exercise the shipped preload and validated IPC instead of pixel coordinates
        // and menu commands that no longer open the former Studio editor.
        const result = await wc.executeJavaScript(`(async()=>{
          const call=async(op,data)=>{const reply=await window.social.call(op,data);if(!reply.ok)throw new Error(op+' '+reply.error);return reply.result}
          const {active:brand,drafts}=await call('workspace.list',{})
          if(${JSON.stringify(pass)}==='restart'){
            const draft=drafts.find(d=>d.title==='Coastal field notes')
            return call('export.prepare',{brand,id:draft.id,revision:draft.revision})
          }
          const canvas=document.createElement('canvas')
          const ctx=canvas.getContext('2d')
          ctx.fillRect(0,0,100,100)
          const cover=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'))
          const stream=canvas.captureStream(10)
          const recorder=new MediaRecorder(stream,{mimeType:'video/webm'})
          const video=new Promise(resolve=>recorder.ondataavailable=e=>resolve(e.data))
          recorder.start()
          for(let n=0;n<5;n++){
            ctx.clearRect(n*10,0,10,10)
            await new Promise(resolve=>setTimeout(resolve,120))
          }
          recorder.stop()
          const clip=await video
          stream.getTracks().forEach(track=>track.stop())
          const attachments=[]
          for(const [kind,blob] of [['png',cover],['webm',clip]]){
            const asset=await call('media.create',{brand,kind,bytes:new Uint8Array(await blob.arrayBuffer())})
            attachments.push(asset.id)
          }
          return call('brief.save',{brand,id:crypto.randomUUID(),revision:0,title:'Coastal field notes',body:'第一班渡轮 · The first ferry',source:null,account:null,attachments,reminder:null})
        })()`)
        assert(result)
        if (pass === 'restart') {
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
          console.log('PASS renderer IPC save, restart and exported UTF-8 file')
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
