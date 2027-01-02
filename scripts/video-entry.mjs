import { app, dialog } from 'electron'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const dir = process.argv[2]
assert(dir)
app.setPath('userData', dir)
dialog.showErrorBox = () => app.exit(1)
const timer = setTimeout(() => app.exit(2), 30000)

app.on('browser-window-created', (_, win) => {
  const wc = win.webContents
  wc.once('did-finish-load', async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms))
    const execute = (code) => wc.executeJavaScript(code)
    const click = async (text) => {
      for (let i = 0; i < 60; i++) {
        if (
          await execute(
            `(()=>{const b=[...(document.querySelector('dialog[open]')??document).querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(text)}&&!b.disabled);if(!b)return false;b.click();return true})()`
          )
        ) {
          await wait(120)
          return
        }
        await wait(100)
      }
      throw Error('Missing ' + text + ' ' + (await execute('document.body.innerText.slice(-300)')))
    }
    const enter = async (selector, value) => {
      await execute(
        `(()=>{const el=document.querySelector(${JSON.stringify(selector)}); Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),'value').set.call(el,${JSON.stringify(value)});el.dispatchEvent(new Event('input',{bubbles:true}))})()`
      )
      await wait(80)
    }
    try {
      await wait(900)
      assert(wc.getURL().startsWith('file:'))
      await execute(`window.social.call('workspace.language',{locale:'en'})`)
      const workspace = await execute(`(async()=>{
        const brand=(await window.social.call('workspace.list',{})).result.active
        const canvas=document.createElement('canvas')
        canvas.width=640
        canvas.height=480
        for(const color of ['teal','orange']){
          const ctx=canvas.getContext('2d')
          ctx.fillStyle=color
          ctx.fillRect(0,0,640,480)
          const blob=await new Promise(resolve=>canvas.toBlob(resolve))
          const r=await window.social.call('media.create',{brand,kind:'png',bytes:new Uint8Array(await blob.arrayBuffer())})
          if(!r.ok)throw Error('fixture import')
        }
        return brand
      })()`)
      // A nonexistent key slot exercises review only. No secret or provider access.
      const db = new DatabaseSync(join(dir, 'workspace.sqlite'))
      db.prepare("INSERT INTO video_connections VALUES(?,1,'beijing','unavailable-fixture')").run(
        workspace
      )
      db.close()
      await execute('location.reload()')
      await wait(900)
      await click('Content')
      await click('Video Studio')
      await click('New video')
      await enter('dialog input', 'Field notes')
      await enter('dialog textarea', '海风拂过\nAlong the coast')
      await click('Split by line')
      await click('Use storyboard')
      const press = async (selector) => {
        await execute(`document.querySelector(${JSON.stringify(selector)}).click()`)
        await wait(120)
      }
      await press('.videoRefs [role=combobox]')
      assert.equal(await execute('document.querySelectorAll(".videoRefs [role=option]").length'), 2)
      await press('.videoRefs [role=option]')
      await press('.videoRefs [role=option]:last-child')
      await press('.videoRefs [role=combobox]')
      await execute(
        `(()=>{const s=document.querySelector('.videoRefs select');s.value='frames';s.dispatchEvent(new Event('change',{bubbles:true}))})()`
      )
      await wait(100)
      await press('.videoRefs [aria-label="Move later · First frame"]')
      const names = await execute('Array.from(document.querySelectorAll(".videoRef img"),i=>i.alt)')
      assert.equal(names.length, 2)
      await press('.cutBlock:nth-child(2)')
      assert.equal(await execute('document.querySelectorAll(".videoRef").length'), 0)
      await press('.cutBlock:first-child')
      await execute("document.querySelector('.drawerContent').scrollTop=10000")
      await wait(150)
      if (process.env.VIDEO_SCREEN)
        writeFileSync(process.env.VIDEO_SCREEN, (await wc.capturePage()).resize({ width: 1150 }).toPNG())
      await click('Save & generate take')
      for (let i = 0; i < 40; i++) {
        if (await execute('document.querySelector(".confirmDialog button.primary")?.disabled===false'))
          break
        await wait(100)
      }
      assert.equal(
        await execute('document.querySelector(".confirmDialog button.primary")?.disabled'),
        false
      )
      assert.deepEqual(
        await execute(
          'Array.from(document.querySelectorAll(".confirmDialog img.assetThumbnail"),i=>i.alt)'
        ),
        names
      )
      assert.match(
        await execute('document.querySelector(".confirmDialog").innerText'),
        /First frame[\s\S]*Last frame/
      )
      if (process.env.VIDEO_APPROVAL)
        writeFileSync(
          process.env.VIDEO_APPROVAL,
          (await wc.capturePage()).resize({ width: 1150 }).toPNG()
        )
      await press('.confirmDialog [data-cancel]')
      assert.equal(
        await execute(
          `(async()=>{const brand=${JSON.stringify(workspace)};const {projects}= (await window.social.call("video.list",{brand})).result;return (await window.social.call("video.tasks",{brand,id:projects[0].id})).result.length})()`
        ),
        0
      )
      console.log(
        'PASS workspace image selection, frame ordering, per-shot isolation, approval thumbnails and cancellation'
      )
      await click('Review & export')
      await click('Render MP4')
      for (let i = 0; i < 100; i++) {
        if (await execute('document.querySelector("dialog video")?.readyState>=2')) break
        await wait(120)
      }
      const duration = await execute('document.querySelector("dialog video")?.duration')
      assert(
        Math.abs(duration - 8) < 0.1,
        'Missing playable render ' + (await execute('document.body.innerText.slice(-300)'))
      )
      const ink = await execute(
        `(()=>{const v=document.querySelector('dialog video');const c=document.createElement('canvas');c.width=v.videoWidth;c.height=v.videoHeight;const ctx=c.getContext('2d');ctx.drawImage(v,0,0);return ctx.getImageData(0,550,720,180).data.filter((n,i)=>i%4===0&&n>200).length})()`
      )
      assert(ink > 100, 'Caption ink missing in decoded frame')
      await click('Use in campaign')
      assert.match(await execute('document.querySelector("dialog").textContent'), /video-r1-.*\.mp4/)
      console.log(
        'PASS',
        await execute('document.querySelector("script[src]").src.split("/").pop()'),
        duration,
        's, local render, playback and campaign attachment'
      )
      clearTimeout(timer)
      app.exit(0)
    } catch (e) {
      console.error(e)
      app.exit(1)
    }
  })
})
await import('../out/main/index.js')
