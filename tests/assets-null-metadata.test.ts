import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { JSDOM } from 'jsdom'
import { setTimeout as delay } from 'node:timers/promises'
import { fixture } from './support'
import type { Event as DesktopEvent } from '../src/shared/types'

test('assets without asset_metadata rows return an empty tags array and render cleanly in AssetsHub', async (t) => {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'Legacy Assets' })).active
  const assetId = '44a93348-47ef-4b3c-8003-237b3a6613a1'

  // Legacy asset row with NO matching asset_metadata row (LEFT JOIN produces NULL tags_json)
  f.app.state.db
    .prepare('INSERT INTO assets(id, brand, name, mime, bytes) VALUES(?, ?, ?, ?, ?)')
    .run(assetId, brand, 'legacy-photo.jpeg', 'image/jpeg', Buffer.from([0xff, 0xd8, 0xff]))

  const listed = await f.call('assets.list', { brand })
  assert.equal(listed.length, 1)
  assert.deepEqual(listed[0].tags, [])
  assert.equal(listed[0].rights, '')
  assert.equal(listed[0].aspectRatio, '')

  // Mount the real compiled renderer bundle and open Content -> Assets & Packagers
  const dom = new JSDOM('<html><body><div id="root"></div></body></html>', {
    runScripts: 'outside-only',
    url: 'https://offline.invalid/'
  })
  const w = dom.window
  t.after(() => w.close())
  const errors: unknown[] = []
  w.addEventListener('error', (e) => errors.push(e.error || e.message))
  Object.assign(w, {
    social: {
      dirty: () => {},
      close: () => {},
      cancel: (id?: string) => f.app.cancel(id),
      respondConfirm: () => {},
      on: (_fn: (e: DesktopEvent) => void) => () => {},
      call: (op: string, data: unknown) =>
        op === 'agent.scan'
          ? Promise.resolve({ ok: true, result: [] })
          : f.app.dispatch({ op, v: 1, data })
    }
  })

  const js = readdirSync('out/renderer/assets').find((n) => n.endsWith('.js'))!
  w.eval(
    readFileSync('out/renderer/assets/' + js, 'utf8').replaceAll(
      'import.meta.url',
      '"https://offline.invalid/entry.js"'
    )
  )
  const doc = w.document
  const waitFor = async (fn: () => boolean, label: string) => {
    for (let i = 0; i < 100; i++) {
      await delay(15)
      if (fn()) return
    }
    assert.fail(`Timed out waiting for ${label}`)
  }

  await waitFor(() => !!doc.querySelector('[aria-busy=false]'), 'initial load')
  Array.from(doc.querySelectorAll('button'))
    .find((b) => b.textContent?.trim() === 'Content')!
    .click()
  await waitFor(() => doc.body.textContent?.includes('Assets & Packagers') ?? false, 'Content page')
  Array.from(doc.querySelectorAll('button'))
    .find((b) => b.textContent?.includes('Assets & Packagers'))!
    .click()
  await waitFor(() => doc.body.textContent?.includes('legacy-photo.jpeg') ?? false, 'AssetsHub list')
  assert.deepEqual(errors, [])
})
