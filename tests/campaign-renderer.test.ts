import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { JSDOM } from 'jsdom'
import { formatApprovalPrompt } from '../src/main/confirm'
import { saveInventory } from '../src/features/setup/inventory'
import type { Event as DesktopEvent } from '../src/shared/types'
import { PNG, campaignFixture } from './campaign-fixture'

test('chat to campaign to published post through the desktop UI', async (t) => {
  const { f, brand, add, control, deliveries } = await campaignFixture(t)
  const xhs = await add('xiaohongshu', 'Harbor XHS')
  await add('x', 'Global X', 'harborx', false)
  await f.call('automation.bind', { brand, engine: 'codex', instance: 'ds-1' })
  control.reply = () => '# Harbor notes\n\nThe **morning** ferry.'
  await f.call('content.chatSend', { brand, engine: 'codex', message: 'Write a note' })
  const inventory = saveInventory(f.app.state.db, [
    { id: 'codex', locations: [join(f.dir, 'codex')], version: '1.0.0' }
  ])

  const dom = new JSDOM('<html><body><div id="root"></div></body></html>', {
    runScripts: 'outside-only',
    url: 'https://offline.invalid/'
  })
  const w = dom.window
  t.after(() => w.close())
  const listeners = new Set<(e: DesktopEvent) => void>()
  const emit = (e: DesktopEvent) => listeners.forEach((l) => l(e))
  f.app.state.changed = () => emit({ type: 'changed', brand })
  let answer: (ok: boolean) => void = () => {}
  f.ports.approve = (a) =>
    new Promise((resolve) => {
      answer = resolve
      emit({ type: 'confirm', id: 'c1', prompt: formatApprovalPrompt(a, f.app.state.locale) })
    })
  const ops: string[] = []
  Object.assign(w, {
    social: {
      dirty: () => {},
      close: () => {},
      cancel: () => {},
      respondConfirm: (_: string, ok: boolean) => answer(ok),
      on: (l: (e: DesktopEvent) => void) => {
        listeners.add(l)
        return () => listeners.delete(l)
      },
      call: (op: string, data: unknown) => {
        ops.push(op)
        return op === 'agent.scan'
          ? Promise.resolve({ ok: true, result: inventory })
          : f.app.dispatch({ op, v: 1, data })
      }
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
  const until = async <T>(find: () => T | null | undefined | false, what: string): Promise<T> => {
    for (let i = 0; i < 150; i++) {
      await delay(15)
      const hit = doc.querySelector('[aria-busy=false]') && find()
      if (hit) return hit
    }
    assert.fail(what + ' · ' + doc.body.textContent?.slice(-600))
  }
  const top = (): ParentNode => [...doc.querySelectorAll('dialog[open]')].pop() ?? doc
  const q = <T extends HTMLElement = HTMLElement>(s: string) => until(() => doc.querySelector<T>(s), s)
  const button = (text: string, scope: () => ParentNode = top) =>
    until(
      () => [...scope().querySelectorAll('button')].find((b) => b.textContent?.trim() === text),
      text
    )
  const click = async (text: string, scope?: () => ParentNode) => {
    const b = await button(text, scope)
    await until(() => !b.disabled, text + ' enabled')
    b.click()
    await delay(30)
  }
  const enter = async (s: string, value: string) => {
    const el = await q(s)
    const proto = el.tagName === 'TEXTAREA' ? w.HTMLTextAreaElement : w.HTMLInputElement
    Object.getOwnPropertyDescriptor(proto.prototype, 'value')!.set!.call(el, value)
    el.dispatchEvent(new w.Event('input', { bubbles: true }))
    await delay(30)
  }
  const seen = (text: string | RegExp) =>
    until(() => {
      const body = doc.body.textContent ?? ''
      return typeof text === 'string' ? body.includes(text) : text.test(body)
    }, String(text))

  // Chat → campaign
  await click('Content')
  await click('Publish')
  await seen('Selected conversation artifacts become a campaign')
  assert((await button('Continue to review')).disabled)
  ;(await q('dialog[open] [aria-label="Target accounts"]')).click()
  for (const name of ['Harbor XHS', 'Global X']) {
    const opt = await until(
      () =>
        [...doc.querySelectorAll<HTMLElement>('[aria-multiselectable] [role=option]')].find((o) =>
          o.textContent?.includes(name)
        ),
      name
    )
    opt.click()
    await delay(30)
  }
  await seen('you can attach it in the next step')
  await click('Continue to review')

  // Blocked until media and wording are fixed
  const card = await q(`[data-account="${xhs}"]`)
  const inCard = () => card
  assert.match(card.textContent!, /1 to fix/)
  assert.match(card.textContent!, /Requires 1–9 JPEG or PNG images/)
  assert.match(card.textContent!, /The morning ferry\./)
  assert(card.querySelector('.identity svg.mark'))
  assert.match(card.textContent!, /Codex/)
  await seen('Manual export')
  assert((await button('Review and publish (0)')).disabled)

  await click('Edit', inCard)
  await enter('[name=variantBody]', '全网第一 ferry')
  await click('Replace with “口碑热销”')
  assert.equal((await q<HTMLTextAreaElement>('[name=variantBody]')).value, '口碑热销 ferry')
  const file = join(f.dir, 'ferry.png')
  writeFileSync(file, PNG)
  f.ports.selectMedia = async () => file
  await click('Import media')
  await seen('All checks passed')
  await q('dialog[open] .campThumb img')
  await click('Save version')
  await seen('Review and publish (1)')

  // Review, decline, then approve
  await click('Review and publish (1)')
  const review = await q('.campReview')
  assert.match(review.textContent!, /口碑热销 ferry/)
  assert.match(review.textContent!, /ferry\.png/)
  assert.match(review.textContent!, /Desk/)
  assert((await button('Publish 1 post…')).disabled)
  const consent = await q<HTMLInputElement>('[name=campaignConsent]')
  consent.click()
  await delay(30)
  await click('Save as platform draft')
  assert(!consent.checked, 'changing the mode resets consent')
  await click('Publish publicly')
  consent.click()
  await click('Publish 1 post…')
  assert.equal((await q('.confirmReviewedContent')).textContent, 'Harbor notes\n\n口碑热销 ferry')
  assert.match((await q('.confirmReviewed')).textContent!, /Codex/)
  await click('Cancel')
  await until(() => !doc.querySelector('.confirmDialog'), 'confirm closed')
  assert.equal(deliveries().length, 0)
  assert(doc.querySelector('.campReview'))

  consent.click()
  await click('Publish 1 post…')
  await click('Approve')
  await until(() => deliveries()[0]?.state === 'verified', 'verified')
  assert.equal(control.typed.b, '口碑热销 ferry')
  await seen('1 of 1 posts completed or scheduled.')
  await seen('Publish Queue')

  // Queue ↔ campaign
  ;(await q('.job')).click()
  await click('Open campaign')
  await seen('Published & verified')
  const done = await q(`[data-account="${xhs}"]`)
  assert(![...done.querySelectorAll('button')].some((b) => b.textContent === 'Edit'))
  await click('View in queue', () => done)
  await seen('Verified destination')
  ;(await q('dialog[open] .drawerTitle button')).click()
  await delay(30)

  // The same chat offers its existing campaign
  await click('Queue post')
  await click('Open existing campaign')
  await seen('Published & verified')

  await click('Settings')
  await click('简体中文')
  await click('新建发布任务')
  await click('打开已有企划')
  await seen('已发布并核实')
  await seen('手动导出')
  assert(!ops.includes('delivery.approveBatch'))
})
