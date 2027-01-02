import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { JSDOM } from 'jsdom'
import { setTimeout as delay } from 'node:timers/promises'
import { fixture } from './support'
import type { Event as DesktopEvent } from '../src/shared/types'

test('Comments Inbox displays platform name, account ownership, and supports filtering by account', async (t) => {
  const listeners = new Set<(event: DesktopEvent) => void>()
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'Editorial' })).active
  const dy = (
    await f.call('account.add', {
      brand,
      platform: 'douyin',
      label: 'Harbor Video',
      handle: 'harbor_demo'
    })
  ).id
  const wx = (
    await f.call('account.add', {
      brand,
      platform: 'weixin-official',
      label: 'Founder Notes',
      handle: 'founder_wx'
    })
  ).id
  await f.call('account.bindBrowser', { brand, id: dy, instance: 'ds-1' })
  await f.call('account.bindBrowser', { brand, id: wx, instance: 'ds-1' })

  const now = Date.now()
  const db = f.app.state.db
  db.prepare(
    `INSERT INTO watches(id,brand,kind,url,account,binding,engine,identity,interval,due,threshold,anchor,workflow_id,alert_metric)
     VALUES(?,?,?,?,?,?,?,?,0,NULL,NULL,NULL,NULL,NULL)`
  ).run('w-dy', brand, 'post', 'https://www.douyin.com/video/123456', dy, 'b1', 'codex', 'i1')
  db.prepare(
    `INSERT INTO watches(id,brand,kind,url,account,binding,engine,identity,interval,due,threshold,anchor,workflow_id,alert_metric)
     VALUES(?,?,?,?,?,?,?,?,0,NULL,NULL,NULL,NULL,NULL)`
  ).run('w-wx', brand, 'post', 'https://mp.weixin.qq.com/s/demo-article', wx, 'b2', 'codex', 'i1')

  db.prepare(
    `INSERT INTO comments(watch,key,author,body,posted,firstSeen,seen,lastSeen,remote_id)
     VALUES(?,?,?,?,?,?,0,?,?)`
  ).run('w-dy', 'c1', '海边读者', '下一期什么时候更新？', '6天前', now, now, '101')
  db.prepare(
    `INSERT INTO comments(watch,key,author,body,posted,firstSeen,seen,lastSeen,remote_id)
     VALUES(?,?,?,?,?,?,0,?,?)`
  ).run('w-wx', 'c2', 'South reader', 'Great deep dive!', '2h ago', now - 1000, now - 1000, '102')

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
      cancel: (id?: string) => f.app.cancel(id),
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

  async function waitFor(fn: () => boolean, label: string) {
    for (let i = 0; i < 100; i++) {
      await delay(15)
      if (fn()) return
    }
    assert.fail(`Timed out waiting for ${label}: ${doc.body.textContent?.slice(-300)}`)
  }

  await waitFor(() => !!doc.querySelector('[aria-busy=false]'), 'initial load')

  const inboxBtn = Array.from(doc.querySelectorAll('button')).find(
    (b) => b.textContent?.trim() === 'Comments Inbox'
  )
  assert(inboxBtn)
  inboxBtn.click()

  await waitFor(() => doc.querySelectorAll('.inboxCommentCard').length === 2, 'inbox comment cards')

  const cards = Array.from(doc.querySelectorAll('.inboxCommentCard'))
  const dyCard = cards.find((c) => c.textContent?.includes('海边读者'))!
  const wxCard = cards.find((c) => c.textContent?.includes('South reader'))!
  assert(dyCard && wxCard)

  // Each card clearly shows its own platform name, platform logo, and account name/handle
  const dyMeta = dyCard.querySelector('.inboxCommentMeta')!
  assert.match(dyMeta.textContent || '', /Harbor Video/)
  assert.match(dyMeta.textContent || '', /@harbor_demo/)
  assert.match(dyMeta.textContent || '', /Douyin/)
  assert.equal(dyMeta.querySelectorAll('svg.mark').length, 1)

  const wxMeta = wxCard.querySelector('.inboxCommentMeta')!
  assert.match(wxMeta.textContent || '', /Founder Notes/)
  assert.match(wxMeta.textContent || '', /@founder_wx/)
  assert.match(wxMeta.textContent || '', /Weixin Official Accounts/)
  assert.equal(wxMeta.querySelectorAll('svg.mark').length, 1)

  // Filter by account narrows the inbox cleanly
  const filterCombo = doc.querySelector<HTMLButtonElement>(
    'button[role="combobox"][aria-label="Filter comments by account"]'
  )
  assert(filterCombo)
  filterCombo.click()
  await waitFor(() => doc.querySelectorAll('[role="option"]').length >= 3, 'account filter options')
  const wxOption = Array.from(doc.querySelectorAll<HTMLButtonElement>('[role="option"]')).find((b) =>
    b.textContent?.includes('Founder Notes')
  )
  assert(wxOption)
  wxOption.click()
  await waitFor(
    () => doc.querySelectorAll('.inboxCommentCard').length === 1,
    'filtered to Founder Notes'
  )
  assert.match(doc.querySelector('.inboxCommentCard')?.textContent || '', /South reader/)
  assert.doesNotMatch(doc.querySelector('.inboxCommentCard')?.textContent || '', /海边读者/)
})
