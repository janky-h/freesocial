import { app, dialog, safeStorage } from 'electron'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const dir = process.argv[2]
assert(dir)
app.setPath('userData', dir)
dialog.showErrorBox = () => app.exit(1)
const timer = setTimeout(() => app.exit(2), 50000)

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
      // Isolate the fixture from the OS vault and all remote generation.
      const jpeg = await execute(`(()=>{
        const canvas=document.createElement('canvas')
        canvas.width=1600
        canvas.height=2848
        const ctx=canvas.getContext('2d')
        ctx.fillStyle='#395575'
        ctx.fillRect(0,0,1600,2848)
        return canvas.toDataURL('image/jpeg').split(',')[1]
      })()`)
      let imageRequests = 0
      let originals
      globalThis.fetch = async (url, options) => {
        assert.equal(String(url), 'https://ark.cn-beijing.volces.com/api/v3/images/generations')
        const body = JSON.parse(options.body)
        assert.match(body.prompt, /^Blue light on the water[\s\S]*character identity/)
        assert.equal(body.image.length, 2)
        assert(body.image.every((image) => image.startsWith('data:image/png;base64,')))
        originals = body.image
        assert.equal(body.size, '1600x2848')
        imageRequests++
        return Response.json({ model: body.model, data: [{ size: body.size, b64_json: jpeg }] })
      }
      safeStorage.decryptString = (bytes) => {
        assert.equal(bytes.toString(), 'isolated')
        return 'local-fixture'
      }
      writeFileSync(join(dir, 'vault', 'image-fixture.bin'), 'isolated')
      const db = new DatabaseSync(join(dir, 'workspace.sqlite'))
      db.prepare("INSERT INTO video_connections VALUES(?,1,'beijing','image-fixture')").run(workspace)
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
      await click('Choose characters')
      await press('.characterRefs [role=combobox]')
      for (let i = 0; i < 20; i++) {
        if (await execute('document.querySelectorAll(".characterRefs [role=option] img").length===2'))
          break
        await wait(100)
      }
      assert.equal(
        await execute('document.querySelectorAll(".characterRefs [role=option] img").length'),
        2
      )
      await enter('.characterRefs input[type=search]', 'missing-character')
      assert.equal(await execute('document.querySelectorAll(".characterRefs [role=option]").length'), 0)
      await enter('.characterRefs input[type=search]', '')
      await press('.characterRefs [role=option]')
      await press('.characterRefs [role=option]:last-child')
      await press('.characterRefs [role=combobox]')
      const characterNames = await execute(
        'Array.from(document.querySelectorAll(".characterRefs img"),i=>i.alt)'
      )
      assert.equal(characterNames.length, 2)
      await press('.characterRefs [aria-label="Move later · Image 1"]')
      characterNames.reverse()
      if (process.env.VIDEO_CHARACTER_SCREEN)
        writeFileSync(
          process.env.VIDEO_CHARACTER_SCREEN,
          (await wc.capturePage()).resize({ width: 1150 }).toPNG()
        )
      await click('Hide references')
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
      await click('Generate reference')
      assert.equal(await execute('document.querySelector(".imagePrompt").value'), 'Along the coast')
      await enter('.imagePrompt', 'Blue light on the water')
      await click('Save & generate image')
      const review = await execute('document.querySelector(".confirmDialog").innerText')
      assert.match(review, /doubao-seedream-4-5-251128/)
      assert.match(review, /Blue light on the water/)
      assert.match(review, /character originals/)
      assert.deepEqual(
        await execute('Array.from(document.querySelectorAll(".confirmDialog img"),i=>i.alt)'),
        characterNames
      )
      assert.doesNotMatch(review, /海风拂过|Along the coast/)
      await press('.confirmDialog [data-cancel]')
      assert.equal(imageRequests, 0)
      await click('Save & generate image')
      await press('.confirmDialog button.primary')
      for (let i = 0; i < 40; i++) {
        if (await execute('document.querySelector(".videoRef img")?.naturalWidth===1600')) break
        await wait(100)
      }
      assert.equal(imageRequests, 1)
      assert.equal(await execute('document.querySelector(".videoRef img")?.naturalHeight'), 2848)
      assert.match(await execute('document.querySelector(".videoRef img").alt'), /shot-2-reference/)
      await press('.videoRef .referencePreview')
      assert(await execute('document.querySelector(".videoRef img").clientHeight>200'))
      await press('.videoRef .referencePreview')
      if (process.env.VIDEO_IMAGE_SCREEN) {
        await execute("document.querySelector('.drawerContent').scrollTop=10000")
        await wait(100)
        writeFileSync(
          process.env.VIDEO_IMAGE_SCREEN,
          (await wc.capturePage()).resize({ width: 1150 }).toPNG()
        )
      }
      await press('.cutBlock:first-child')
      assert.equal(await execute('document.querySelector(".imagePrompt").value'), '海风拂过')
      await click('Hide image prompt')
      console.log(
        'PASS image prompt isolation, decline, simulated paid response, native JPEG decode, save and thumbnail'
      )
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
      // Serve the locally rendered fixture through the real provider parsing and save path.
      const store = new DatabaseSync(join(dir, 'workspace.sqlite'), { readOnly: true })
      const media = store.prepare("SELECT bytes FROM assets WHERE mime='video/mp4'").get().bytes
      store.close()
      const base = 'https://ark.cn-beijing.volces.com/api/v3/'
      const storage = 'https://ark-content-generation-fixture.tos-cn-beijing.volces.com/clip.mp4'
      let clips = 0,
        checks = 0
      globalThis.fetch = async (url, options) => {
        if (String(url) === storage) return new Response(media)
        if (options.method === 'GET') {
          checks++
          return Response.json({
            id: String(url).split('/').pop(),
            model: 'doubao-seedance-2-0-260128',
            status: 'succeeded',
            content: { video_url: storage }
          })
        }
        const body = JSON.parse(options.body)
        if (String(url) === base + 'images/generations') {
          assert.equal(
            body.prompt.split('\n')[0],
            imageRequests === 1 ? '海风拂过' : 'Blue light on the water'
          )
          assert.deepEqual(body.image, originals)
          imageRequests++
          return Response.json({ model: body.model, data: [{ size: body.size, b64_json: jpeg }] })
        }
        assert.equal(String(url), base + 'contents/generations/tasks')
        assert.equal(body.content.length, 2)
        assert.equal(body.content[0].text, clips === 0 ? '海风拂过' : 'Along the coast')
        assert.equal(body.content[1].role, 'reference_image')
        assert.equal(body.content[1].image_url.url, 'data:image/jpeg;base64,' + jpeg)
        clips++
        return Response.json({ id: 'fixture-' + clips })
      }
      await click('Batch generation')
      await click('Generate all images')
      assert.deepEqual(
        await execute('Array.from(document.querySelectorAll(".confirmDialog img"),i=>i.alt)'),
        characterNames
      )
      assert.match(await execute('document.querySelector(".confirmDialog").innerText'), /2 paid images/)
      await press('.confirmDialog button.primary')
      await click('Generate all clips')
      console.log('PASS character selection, ordering, shared upload review and reuse for every image')
      assert.equal(imageRequests, 3)
      assert.equal(clips, 0)
      for (let n = 0; n < 40; n++) {
        if (await execute('document.querySelector(".confirmDialog button.primary")?.disabled===false'))
          break
        await wait(100)
      }
      assert.equal(
        await execute('document.querySelectorAll(".confirmDialog img.assetThumbnail").length'),
        2
      )
      await press('.confirmDialog [data-cancel]')
      assert.equal(clips, 0)
      if (process.env.VIDEO_BATCH_SCREEN)
        writeFileSync(
          process.env.VIDEO_BATCH_SCREEN,
          (await wc.capturePage()).resize({ width: 1150 }).toPNG()
        )
      await click('Generate all clips')
      for (let n = 0; n < 40; n++) {
        if (await execute('document.querySelector(".confirmDialog button.primary")?.disabled===false'))
          break
        await wait(100)
      }
      await press('.confirmDialog button.primary')
      await click('Use all clips')
      assert.equal(clips, 2)
      assert.equal(checks, 2)
      await click('Render MP4')
      for (let n = 0; n < 120; n++) {
        if (
          await execute(
            'document.querySelector("dialog video")?.readyState>=2 && document.querySelector("dialog select")?.options.length===2'
          )
        )
          break
        await wait(100)
      }
      assert.equal(await execute('document.querySelector("dialog select")?.options.length'), 2)
      assert(Math.abs((await execute('document.querySelector("dialog video")?.duration')) - 8) < 0.1)
      await click('Use in campaign')
      assert.match(await execute('document.querySelector("dialog").textContent'), /video-r4-.*\.mp4/)
      console.log(
        'PASS batch image and clip reviews, cancellation, two saved clips, apply all and render'
      )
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
