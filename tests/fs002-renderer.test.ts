import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { JSDOM } from 'jsdom'
import { setTimeout as delay } from 'node:timers/promises'
import { fixture } from './support'
import type { Event as DesktopEvent } from '../src/shared/types'

async function mountDesktop(t: TestContext, prepare?: (f: ReturnType<typeof fixture>) => Promise<void>) {
  const listeners = new Set<(event: DesktopEvent) => void>()
  const f = fixture(t)
  await prepare?.(f)
  const dom = new JSDOM('<html><body><div id="root"></div></body></html>', {
    runScripts: 'outside-only',
    url: 'https://offline.invalid/'
  })
  const w = dom.window
  t.after(() => w.close())
  Object.assign(w, {
    social: {
      dirty: () => {},
      close: () => {},
      cancel: () => {},
      respondConfirm: () => {},
      on: (notify: (event: DesktopEvent) => void) => {
        listeners.add(notify)
        return () => listeners.delete(notify)
      },
      call: (op: string, data: unknown) =>
        op === 'agent.scan'
          ? Promise.resolve({ ok: true, result: [] })
          : f.app.dispatch({ op, v: 1, data })
    }
  })
  const js = readdirSync('out/renderer/assets').find((n) => n.endsWith('.js'))!
  const source = readFileSync('out/renderer/assets/' + js, 'utf8')
  w.eval(source.replaceAll('import.meta.url', '"https://offline.invalid/entry.js"'))
  const doc = w.document

  async function ready() {
    for (let i = 0; i < 80; i++) {
      await delay(15)
      if (doc.querySelector('[aria-busy=false]')) return
    }
    assert.fail('UI stayed busy')
  }
  async function click(text: string) {
    const surface = doc.querySelector('dialog[open]') ?? doc
    const btn = Array.from(surface.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === text
    )
    assert(btn && !btn.disabled, `Missing button: ${text}`)
    btn.click()
    await ready()
  }
  await ready()
  return { doc, click, ready, f }
}

test('FS-002 renderer uses right-side Drawers for all creation/edit flows and pairs app logos with names in EN and zh-CN', async (t) => {
  const { doc, click } = await mountDesktop(t, async (f) => {
    const brand = (await f.call('workspace.create', { name: 'Harbor Roast' })).active
    await f.call('account.add', { brand, platform: 'xiaohongshu', label: 'Harbor XHS' })
    await f.call('account.add', { brand, platform: 'x', label: '@HarborGlobal' })
  })

  // 1. Brand Playbook -> Edit brand voice opens right-side Drawer
  await click('Brand Playbook')
  assert.match(doc.body.textContent!, /Positioning & Target Audience/)
  await click('Edit brand voice')
  assert(doc.querySelector('dialog.drawer[open]'), 'Edit brand voice must open Drawer')
  await click('Save v1')
  assert.equal(doc.querySelector('dialog.drawer[open]'), null)
  assert.match(doc.body.textContent!, /Revision v1/)

  // 2. Content -> Campaigns 1->N -> New campaign opens right-side Drawer with platform logos
  await click('Content')
  await click('Campaigns 1→N')
  assert.match(doc.body.textContent!, /Campaigns · 1-to-N Multi-Channel Matrix/)
  await click('New campaign')
  const campDrawer = doc.querySelector('dialog.drawer[open]')
  assert(campDrawer, 'New campaign must open Drawer')
  assert(campDrawer.querySelector('[role="combobox"]'), 'Account selector must use AccountMultiCombobox')
  assert(campDrawer.querySelector('.identity svg.mark'), 'Account choices must render platform logos')
  await click('Cancel')

  // 3. Assets & Packagers -> platform packagers show platform logos and open Drawer
  await click('Assets & Packagers')
  assert.match(doc.body.textContent!, /9:16 Safe-Zone Inspector/)
  assert(
    doc.querySelector('.opsCard .identity svg.mark'),
    'Safe-zone header must show Douyin/TikTok logos'
  )

  // 4. Analytics & Benchmarks -> Add benchmark opens Drawer with logo-bearing platform buttons
  await click('Analytics & Benchmarks')
  await click('Add benchmark')
  const benchDrawer = doc.querySelector('dialog.drawer[open]')
  assert(benchDrawer, 'Add benchmark must open Drawer')
  assert(benchDrawer.querySelector('[role="combobox"]'), 'Platform selector must use PlatformCombobox')
  assert(benchDrawer.querySelector('.identity svg.mark'), 'Benchmark platform picker must show logos')
  await click('Cancel')

  // 5. Operator Playbooks -> Click playbook row opens Drawer, Save & Run now halts at Awaiting Approval
  await click('Playbooks')
  assert.match(doc.body.textContent!, /Morning Operations Briefing/)
  const pbRow = Array.from(doc.querySelectorAll('button.quietRow')).find((b) =>
    b.textContent?.includes('Morning Operations Briefing')
  ) as HTMLButtonElement | undefined
  assert(pbRow, 'Morning Operations Briefing row should exist')
  pbRow.click()
  await new Promise((r) => setTimeout(r, 40))
  assert(doc.querySelector('dialog.drawer[open]'), 'Clicking playbook row must open Drawer')
  assert(doc.querySelector('dialog [role=combobox]'))
  assert.match(doc.querySelector('dialog')!.textContent!, /Run once/)
  await click('Summarize saved data')
  assert.match(doc.body.textContent!, /Awaiting Approval/)

  // 6. Switch to Simplified Chinese via Settings
  await click('Settings')
  await click('简体中文')
  assert.match(doc.body.textContent!, /品牌大脑/)
  assert.match(doc.body.textContent!, /数据与对标/)
  assert.match(doc.body.textContent!, /自动化剧本/)
  await click('品牌大脑')
  assert.match(doc.body.textContent!, /品牌定位与核心受众/)
})
