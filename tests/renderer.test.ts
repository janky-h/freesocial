import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { chmodSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { JSDOM } from 'jsdom'
import { setTimeout as delay } from 'node:timers/promises'
import { doc as draftFixture, fixture } from './support'
import { checkDashboardIdentity } from './dashboard-identity'
import { saveInventory } from '../src/features/setup/inventory'
import type { Output, Reply } from '../src/shared/api'
import type { Event as DesktopEvent } from '../src/shared/types'
async function desktop(
  t: TestContext,
  prepare?: (f: ReturnType<typeof fixture>) => Promise<void>,
  scan: () => Promise<Reply<Output<'agent.scan'>>> = async () => ({ ok: true, result: [] })
) {
  const listeners = new Set<(event: DesktopEvent) => void>()
  const f = fixture(t, (jobs) => {
    for (const notify of listeners) notify({ type: 'jobs', jobs })
  })
  f.ports.accountSyncPreview = (event) => {
    for (const notify of listeners) notify(event)
  }
  await prepare?.(f)
  const dom = new JSDOM('<html><body><div id="root"></div></body></html>', {
    runScripts: 'outside-only',
    url: 'https://offline.invalid/'
  })
  const w = dom.window
  t.after(() => w.close())
  const confirmResponses = new Map<string, (accepted: boolean) => void>()
  Object.assign(w, {
    social: {
      dirty: () => {},
      close: () => {},
      cancel: (id?: string) => f.app.cancel(id),
      respondConfirm: (id: string, accepted: boolean) => {
        const resolve = confirmResponses.get(id)
        if (!resolve) return
        confirmResponses.delete(id)
        resolve(accepted)
      },
      on: (notify: (event: DesktopEvent) => void) => {
        listeners.add(notify)
        return () => listeners.delete(notify)
      },
      call: (op: string, data: unknown) =>
        op === 'agent.scan' ? scan() : f.app.dispatch({ op, v: 1, data })
    }
  })
  const js = readdirSync('out/renderer/assets').find((n) => n.endsWith('.js'))!
  const source = readFileSync('out/renderer/assets/' + js, 'utf8')
  w.eval(source.replaceAll('import.meta.url', '"https://offline.invalid/entry.js"'))
  const doc = w.document
  const q = (s: string) => {
    const el = doc.querySelector<HTMLElement>(s)
    assert(el, s)
    return el
  }
  async function ready() {
    for (let i = 0; i < 80; i++) {
      await delay(15)
      if (doc.querySelector('[aria-busy=false]')) return
    }
    assert.fail(doc.body.textContent?.slice(0, 200))
  }
  async function enter(selector: string, text: string) {
    const el = q(selector)
    const input = el.tagName === 'TEXTAREA' ? w.HTMLTextAreaElement : w.HTMLInputElement
    Object.getOwnPropertyDescriptor(input.prototype, 'value')!.set!.call(el, text)
    el.dispatchEvent(new w.Event('input', { bubbles: true }))
    await ready()
  }
  async function click(text: string) {
    const surface = doc.querySelector('dialog[open]') ?? doc
    const button = Array.from(surface.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === text
    )
    assert(button && !button.disabled, text + ' · ' + doc.body.textContent?.slice(-240))
    button.click()
    await ready()
  }
  await ready()
  function menu(command: Extract<DesktopEvent, { type: 'menu' }>['command']) {
    for (const notify of listeners) notify({ type: 'menu', command })
    return ready()
  }
  return { doc, q, enter, click, ready, f, menu }
}
test('both Account Center sync buttons show live steps and review in one drawer', async (t) => {
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  const { q, ready, click, doc } = await desktop(t, async (f) => {
    const brand = (await f.call('workspace.create', { name: 'Coast' })).active
    const { id } = await f.call('account.add', { brand, platform: 'douyin', label: 'Field notes' })
    await f.call('account.bindBrowser', { brand, id, instance: 'desk' })
    f.ports.detect = async () => ({ status: 'online', instances: [{ id: 'desk', name: 'Desk' }] })
    f.ports.session = async (_, __, run) =>
      run(async (method, args) => {
        const page = {
          pageContextId: 'self',
          revision: 'r1',
          url: 'https://www.douyin.com/user/self?from_tab_name=main'
        }
        if (method === 'page.open') return { ...page, url: args.url }
        if (method === 'page.observe' && args.observationMode === 'compact') return page
        if (method === 'page.wait') return { pageContextId: 'self', until: 'settled', outcome: 'met' }
        if (method === 'page.visual.observe') return '/9j/2Q=='
        if (method === 'page.observe') {
          await gate
          return {
            ...page,
            dom: {
              content:
                '<main><h1>Coast</h1><div>关注 0 粉丝 48</div><p>抖音号： coast_id</p><span>作品 6</span></main>'
            }
          }
        }
        return {}
      })
  })
  await click('Accounts')
  q('.accountRow').click()
  await ready()
  await click('Sync')
  const drawer = q('dialog[open]')
  assert.match(q('.syncPanel [aria-current="step"]').textContent!, /Read the profile/)
  assert.match(drawer.textContent!, /Stop sync/)
  assert.match(q('.syncPanel .openingPreview').textContent!, /Live/)
  assert.equal(q('.syncPanel .openingScreen img').getAttribute('src'), 'data:image/jpeg;base64,/9j/2Q==')
  release()
  await ready()
  assert.equal(q('dialog[open]'), drawer)
  assert.match(drawer.textContent!, /Review profile/)
  assert.doesNotMatch(q('.syncPanel .openingPreview').textContent!, /Live/)
  assert(q('.syncPanel .openingScreen img'))
  assert.doesNotMatch(q('.viewInner .profileTotals').textContent!, /48/)
  await click('Discard')
  assert.equal(doc.querySelector('dialog[open]'), null)
  await click('Sync profile')
  await click('Save profile')
  assert.match(q('.syncPanel').textContent!, /Profile saved locally/)
  await click('Done')
  assert.match(q('.viewInner .profileTotals').textContent!, /48/)
  await click('Set schedule')
  assert.equal((q('dialog .syncInterval select') as HTMLSelectElement).value, '30')
  await click('Save schedule')
  assert.match(q('.viewInner').textContent!, /Every 30 minutes/)
  await click('Edit schedule')
  const select = q('dialog .syncInterval select') as HTMLSelectElement
  select.value = '0'
  select.dispatchEvent(new doc.defaultView!.Event('change', { bubbles: true }))
  await ready()
  await click('Turn off auto-sync')
  assert.match(q('.viewInner').textContent!, /Set schedule/)
})

test('discovery restores the list without blocking navigation or opening an agent', async (t) => {
  let count = 0
  let finish!: (reply: Reply<Output<'agent.scan'>>) => void
  const pending = new Promise<Reply<Output<'agent.scan'>>>((resolve) => {
    finish = resolve
  })
  const { doc, q, ready, enter, click, f } = await desktop(
    t,
    async (f) => {
      saveInventory(f.app.state.db, [{ id: 'codex', locations: ['/fixture/codex'], version: '1.0.0' }])
    },
    async () => (++count === 1 ? pending : { ok: false, error: 'storage' })
  )
  assert.equal(count, 1)
  // Default landing is Operations Dashboard, without Studio or Media tabs in sidebar.
  assert.match(doc.body.textContent!, /Operations Dashboard/)
  assert.doesNotMatch(q('aside.sidebar').textContent!, /\bStudio\b|\bMedia\b/)
  await click('Agents & models')
  assert.match(q('.agentList button').textContent!, /Codex.*Previously detected/)
  assert(!doc.querySelector('.agentList [aria-expanded=true], .agentsDirectory + .form, dialog[open]'))
  finish({
    ok: true,
    result: saveInventory(f.app.state.db, [
      { id: 'codex', locations: [], version: null },
      { id: 'gemini', locations: ['/fixture/gemini'], version: '2.0.0' }
    ])
  })
  await ready()
  assert.match(q('.agentList button:first-child.detected').textContent!, /Gemini CLI.*Detected/)
  assert(!doc.querySelector('dialog[open] .form'))
  q('.agentList button').click()
  await ready()
  assert.match(q('dialog[open] .form h2').textContent!, /Gemini CLI/)
  q('dialog[open] button[aria-label="Close"]').click()
  await ready()
  assert(!doc.querySelector('dialog, .agentsDirectory .pair'))
  await click('Scan again')
  assert.equal(count, 2)
  assert(!doc.querySelector('dialog'))
  assert.match(q('.agentList button').textContent!, /Previously detected/)
  await enter('.agentsDirectory .search input', 'Codex')
  assert(!doc.querySelector('dialog[open] .form'))
  await enter('.agentsDirectory .search input', '')
  assert(!doc.querySelector('dialog[open] .form'))
})
test('queue drawer selects markdown from content library, opens native picker, and has no manual copy editor', async (t) => {
  const { doc, q, enter, click } = await desktop(t)
  await click('Queue post')
  assert(!doc.querySelector('dialog[open] input[name="queueTitle"]'))
  assert(!doc.querySelector('dialog[open] textarea[name="queueBody"]'))
  assert(!doc.querySelector('dialog[open] button[role="combobox"][aria-label="Media attachments"]'))
  assert(q('dialog[open] button[role="combobox"][aria-label="Content source"]'))
  const actions = () => Array.from(doc.querySelectorAll('.drawerActions button'), (b) => b.textContent)
  assert.deepEqual(actions(), ['Cancel', 'Continue to review'])
  const selector = 'dialog[open] input[type="datetime-local"]'
  const schedule = q(selector)
  let opened = 0
  Object.defineProperty(schedule, 'showPicker', { value: () => opened++ })
  schedule.click()
  assert.equal(opened, 1)
  await enter(selector, '2020-06-12T10:30')
  assert.match(q('dialog[open]').textContent!, /Choose a time in the future/)
  await enter(selector, '')
  assert.doesNotMatch(q('dialog[open]').textContent!, /Choose a time in the future/)
  assert.deepEqual(actions(), ['Cancel', 'Continue to review'])
  await click('Cancel')
  await click('Settings')
  await click('简体中文')
  await click('新建发布任务')
  assert(q('dialog[open] button[role="combobox"][aria-label="待发内容"]'))
  assert.deepEqual(actions(), ['取消', '继续审核'])
})
test('operations-first UI omits saved payloads, binds DSphere accounts, configures tray and trends', async (t) => {
  const { doc, q, ready, enter, click, f } = await desktop(t, async (f) => {
    const brand = (await f.call('workspace.create', { name: 'Media' })).active
    await f.call('brief.save', {
      ...draftFixture(brand),
      title: '海边',
      body: 'Quiet water. 安静的海面。'
    })
  })
  await click('Publish Queue')
  assert(!doc.querySelector('.savedPayloads'))

  await click('Accounts')
  await click('Add account')
  await enter('dialog input[type="search"]', '小红书')
  q('.platformPicker button').click()
  await ready()
  await enter('form.form input[maxlength="80"]', '海边日记')
  assert.equal(doc.querySelector('form.form input[maxlength="120"]'), null)
  assert.equal(
    (q('form.form input[type="url"]') as HTMLInputElement).value,
    'https://creator.xiaohongshu.com/'
  )
  await click('Save account')
  assert(!doc.querySelector('dialog'))
  await click('Edit')
  await enter('dialog input[maxlength="80"]', 'Temporary')
  await click('Cancel')
  assert(!doc.body.textContent?.includes('Temporary'))
  await click('Edit')
  await enter('dialog input[maxlength="80"]', '海边日记 2')
  await click('Save changes')
  assert(doc.body.textContent?.includes('海边日记 2'))

  f.ports.detect = async () => ({
    status: 'online',
    installation: 'detected',
    instances: [{ name: 'Test browser', id: 'fixture' }]
  })
  assert.equal(doc.querySelector('.accountOpen'), null)
  await click('Bind DSphere')
  q('dialog[open] button[role="combobox"]').click()
  await ready()
  const instOption = Array.from(doc.querySelectorAll('dialog[open] [role="option"]')).find((b) =>
    b.textContent?.includes('Test browser')
  ) as HTMLButtonElement
  assert(instOption)
  instOption.click()
  await ready()
  await click('Save binding')
  assert(doc.body.textContent?.includes('Bound · DSphere Browser'))

  const actions: string[] = []
  f.ports.session = async (_, instance, run) => {
    assert.equal(instance, 'fixture')
    return run(async (method) => {
      actions.push(method)
      if (method === 'browser.sessions.list')
        return {
          sessions: [
            {
              session: { kind: 'default' },
              sites: [
                { site: 'xiaohongshu.com', state: 'signed-in', observedAccountLabel: '海边日记 2' }
              ]
            }
          ]
        }
      return { pageContextId: 'p1' }
    })
  }
  q('.accountRow button[aria-label="Open in DSphere Browser"]').click()
  await ready()
  assert.deepEqual(actions, ['pages.list', 'page.open', 'agent.work.finish', 'browser.sessions.list'])
  assert.match(q('dialog[open] .openingResult').textContent!, /Tab opened/)
  assert.match(q('.openingTimeline').textContent!, /Signed in/)
  assert.match(q('.openingScreen').textContent!, /No preview/)
  await click('Done')
  assert.equal(doc.querySelector('dialog[open]'), null)
  assert.match(q('.accountStatus').textContent!, /Signed in/)
  q('.accountRow').click()
  await ready()
  assert.equal(q('.viewInner h1').textContent, 'Account Center')
  assert.match(q('.centerAddress').textContent!, /creator\.xiaohongshu\.com/)
  assert.match(q('.viewInner').textContent!, /Profile overview/)
  assert(
    Array.from(doc.querySelectorAll('.viewInner button')).some((b) => b.textContent?.trim() === 'Sync')
  )
  assert(
    Array.from(doc.querySelectorAll('.viewInner button')).some(
      (b) => b.textContent?.trim() === 'Sync profile'
    )
  )
  assert.deepEqual(actions, ['pages.list', 'page.open', 'agent.work.finish', 'browser.sessions.list'])
  q('.viewInner button').click()
  await ready()
  assert(q('.accountRow'))

  await click('Trends')
  assert(doc.body.textContent?.includes('https://www.douyin.com/hot'))
  assert.equal(doc.querySelector('[aria-label="Filter by account"]'), null)

  await click('Dashboard')
  assert.doesNotMatch(q('.sidebar').textContent!, /Monitors/)
  assert.doesNotMatch(q('.dashView').textContent!, /monitor|Trend sources/i)
  const inbox = q('.dashQuickMetrics .dashMiniStat')
  assert.equal(inbox.querySelector('small')?.textContent, 'Unread')
  inbox.click()
  await ready()
  assert.equal(q('main h1').textContent, 'Comments Inbox')
  assert.doesNotMatch(doc.body.textContent!, /in Monitors/)

  await click('Schedule')
  assert(!doc.body.textContent?.includes('Background System Tray Mode'))
  await click('Settings')
  assert.equal(q('.appSettings [role="switch"]').getAttribute('aria-checked'), 'false')
  await click('Off')
  assert.equal(q('.appSettings [role="switch"]').getAttribute('aria-checked'), 'true')

  await click('Accounts')
  const remote = {
    accountId: 'a',
    appId: 'b',
    appName: 'Mastodon',
    accountName: 'Test channel',
    enabled: true,
    allowedActions: ['get', 'open']
  }
  f.ports.work = async (_, __, op) =>
    op === 'list' ? { records: [remote], total: 1 } : { account: remote, remark: 'Follow up' }
  await click('Work Portal')
  await click('Read Work accounts')
  await click('Import')
  assert.equal(doc.querySelector('.work input[maxlength="120"]'), null)
  await click('Import name and remark')
  assert.equal((await f.call('workspace.list', {})).accounts.length, 2)
  assert(doc.body.textContent?.includes('Linked'))
  q('dialog .drawerTitle button').click()
  await ready()
  await click('Settings')
  await click('简体中文')
  assert(doc.body.textContent?.includes('账号管理'))
  assert.doesNotMatch(q('.sidebar').textContent!, /内容监测/)
  assert.match(q('.sidebar').textContent!, /趋势监测/)
  assert.match(q('.sidebar').textContent!, /评论收件箱/)
  f.restart()
  const data = await f.call('workspace.list', {})
  assert.equal(data.locale, 'zh-CN')
  assert.equal(data.trayMode, true)
  assert.equal(data.drafts.length, 1)
  assert.equal(data.drafts[0].body, 'Quiet water. 安静的海面。')
})

test('platform-level Trends switches built-in platform feeds without requiring accounts', async (t) => {
  const { doc, q, click, ready } = await desktop(t, async (f) => {
    await f.call('workspace.create', { name: 'Media' })
  })
  await click('Trends')
  assert(doc.body.textContent?.includes('https://www.douyin.com/hot'))
  assert.equal(doc.querySelector('[aria-label="Filter by account"]'), null)
  const linkedinTab = Array.from(doc.querySelectorAll<HTMLButtonElement>('[role="tab"]')).find((b) =>
    b.textContent?.includes('LinkedIn')
  )
  assert(linkedinTab, 'LinkedIn platform tab')
  linkedinTab.click()
  await ready()
  assert(doc.body.textContent?.includes('https://www.linkedin.com/news/'))
  const weiboTab = Array.from(doc.querySelectorAll<HTMLButtonElement>('[role="tab"]')).find((b) =>
    b.textContent?.includes('Weibo')
  )
  assert(weiboTab, 'Weibo platform tab')
  weiboTab.click()
  await ready()
  assert(doc.body.textContent?.includes('https://s.weibo.com/top/summary'))
  assert(q('.trendsAutoControls select'))
})

test('browser setup automatically shows installation guidance only when missing and offers launch when offline', async (t) => {
  let calls = 0
  const { doc, click, f } = await desktop(t, async (f) => {
    f.ports.detect = async () => {
      calls++
      return { status: 'browser-not-installed', installation: 'not-detected', instances: [] }
    }
  })
  assert(calls >= 1)
  await click('DSphere Browser')
  assert.match(doc.body.textContent!, /Installation guide/)
  assert.doesNotMatch(doc.body.textContent!, /Check connection|dsphere-agent|MCP/i)
  await click('Dashboard')
  f.ports.detect = async () => ({ status: 'offline', installation: 'detected', instances: [] })
  await click('DSphere Browser')
  assert.match(doc.body.textContent!, /Installed on this computer/)
  assert.match(doc.body.textContent!, /Launch DSphere Browser/)
  assert.doesNotMatch(doc.body.textContent!, /Installation guide/)
  await click('Dashboard')
  f.ports.detect = async () => ({
    status: 'online',
    installation: 'detected',
    instances: [{ id: 'test', name: 'Browser one' }]
  })
  await click('DSphere Browser')
  assert.match(doc.body.textContent!, /Browser one/)
  assert.match(doc.body.textContent!, /Local Agent Binding/)
  assert.doesNotMatch(doc.body.textContent!, /Installation guide/)
})

test('user can bind a configured engine to DSphere Browser from the DSphere Browser setup page', async (t) => {
  const { doc, click, f } = await desktop(t, async (f) => {
    const brand = (await f.call('workspace.create', { name: 'BindUI' })).active
    await f.call('profile.save', {
      brand,
      provider: 'custom',
      region: 'custom',
      model: 'Local Runner',
      baseUrl: 'http://127.0.0.1:8080/v1',
      protocol: 'chat-completions',
      key: ''
    })
    f.ports.detect = async () => ({
      status: 'online',
      installation: 'detected',
      instances: [{ id: 'ds-ui', name: 'DSphere UI Instance' }]
    })
  })
  assert.match(doc.body.textContent!, /Bind Local Agent/)
  await click('Bind Local Agent')
  assert.match(doc.body.textContent!, /Local Agent Binding/)
  const combobox = doc.querySelector('.bindingPanel button[role="combobox"]') as HTMLButtonElement
  assert(combobox)
  assert(!doc.querySelector('.bindingPanel [role="option"]'))
  combobox.click()
  await new Promise((r) => setTimeout(r, 30))
  const modelOption = Array.from(doc.querySelectorAll('.bindingPanel [role="option"]')).find((b) =>
    b.textContent?.includes('Local Runner')
  ) as HTMLButtonElement
  assert(modelOption)
  modelOption.click()
  await new Promise((r) => setTimeout(r, 30))
  assert.match(combobox.textContent!, /Local Runner/)
  await click('Save binding')
  assert.match(doc.body.textContent!, /Bound · untested/)
  const snap = await f.call('workspace.list', {})
  assert.equal(snap.automationBinding?.instance, 'ds-ui')
  assert.equal(snap.automationBinding?.status, 'bound')
})

test('one configuration page keeps tab selections and edits a model through its drawer', async (t) => {
  const { doc, q, enter, click, f } = await desktop(t, async (f) => {
    const brand = (await f.call('workspace.create', { name: 'Setup' })).active
    await f.call('profile.save', {
      brand,
      provider: 'custom',
      region: 'custom',
      model: 'Test One',
      baseUrl: 'https://model.example/v1',
      protocol: 'chat-completions',
      key: 'fixture-only'
    })
  })
  await click('Agents & models')
  assert.equal(doc.querySelectorAll('[role=tab]').length, 3)
  await enter('[role=tabpanel]:not([hidden]) input', 'agent')
  await click('LLM providers')
  await click('Edit')
  assert.equal((q('dialog input[name=model]') as HTMLInputElement).value, 'Test One')
  assert.equal((q('dialog input[type=password]') as HTMLInputElement).value, '')
  await enter('dialog input[name=model]', 'Draft change')
  await click('Cancel')
  await click('Edit')
  assert.equal((q('dialog input[name=model]') as HTMLInputElement).value, 'Test One')
  const originalFetch = globalThis.fetch
  t.after(() => {
    globalThis.fetch = originalFetch
  })
  globalThis.fetch = (async () =>
    Response.json({ choices: [{ message: { content: 'OK' } }] })) as typeof fetch
  f.ports.confirm = async () => true
  await click('Test connection')
  assert.match(q('dialog .profileTestStatus').textContent!, /Connection verified · model\.example/)
  await enter('dialog input[name=model]', 'Test Two')
  assert.equal(doc.querySelector('dialog .profileTestStatus'), null)
  await click('Save changes')
  assert(!doc.querySelector('dialog'))
  const profiles = (await f.call('workspace.list', {})).profiles
  assert.equal(profiles.length, 1)
  assert.equal(profiles[0].model, 'Test Two')
  await click('Local agents')
  assert.equal((q('[role=tabpanel]:not([hidden]) input') as HTMLInputElement).value, 'agent')
})

test('Work Portal supports multi-selecting and batch importing social accounts', async (t) => {
  const { doc, q, click, ready, f } = await desktop(t, async (f) => {
    const records = [
      {
        accountId: 'w-xhs',
        appId: 'a-xhs',
        appName: '小红书',
        accountName: 'BrandXHS',
        enabled: true,
        allowedActions: ['get', 'open']
      },
      {
        accountId: 'w-dy',
        appId: 'a-dy',
        appName: '抖音',
        accountName: 'BrandDY',
        enabled: true,
        allowedActions: ['get', 'open']
      }
    ]
    f.ports.detect = async () => ({
      status: 'online',
      installation: 'detected',
      instances: [{ id: 'ds-batch', name: 'dsphere · Default' }]
    })
    f.ports.work = async (_, __, op, args) => {
      if (op === 'list') return { records, total: records.length }
      const rec = records.find((r) => r.accountId === args.accountId)!
      return { account: rec, remark: 'team' }
    }
  })
  await click('Accounts')
  await click('Work Portal')
  await click('Read Work accounts')
  q('dialog[open] input[aria-label="Select all importable accounts"]').click()
  await ready()
  await click('Import selected (2)')
  await click('Import 2 accounts')
  const snap = await f.call('workspace.list', {})
  assert.equal(snap.accounts.length, 2)
  assert.deepEqual(snap.accounts.map((a) => a.platform).sort(), ['douyin', 'xiaohongshu'])
  q('dialog .drawerTitle button').click()
  await ready()
  await click('Queue post')
  assert(!doc.querySelector('dialog[open] .targetCard'))
  q('dialog[open] button[role="combobox"][aria-label="Target accounts"]').click()
  await ready()
  for (const name of ['BrandXHS', 'BrandDY']) {
    const opt = Array.from(doc.querySelectorAll('dialog[open] [role="option"]')).find((el) =>
      el.textContent?.includes(name)
    ) as HTMLButtonElement
    assert(opt, name)
    opt.click()
    await ready()
  }
  const triggerText = q(
    'dialog[open] button[role="combobox"][aria-label="Target accounts"]'
  ).textContent!
  assert(triggerText.includes('BrandXHS') && triggerText.includes('BrandDY'))
})

test('Schedule opens at the next post, changes months and confirms cancellation from the list', async (t) => {
  const due = new Date(new Date().getFullYear() + 1, 0, 31, 11, 45).getTime()
  const { doc, q, click, ready, f } = await desktop(t, async (f) => {
    const brand = (await f.call('workspace.create', { name: 'North shore' })).active
    const account = (await f.call('account.add', { brand, platform: 'douyin', label: 'Coast' })).id
    const post = await f.call('brief.save', {
      ...draftFixture(brand),
      title: 'Field report',
      body: 'Sea fog'
    })
    f.app.state.db
      .prepare(
        `INSERT INTO deliveries(id,brand,doc,revision,account,binding,engine,identity,instance,due,state,created,mode)
      VALUES(?,?,?,?,?,'b','codex','i','desk',?,'scheduled',?,'publish')`
      )
      .run(
        '00000000-0000-4000-8000-000000000033',
        brand,
        post.id,
        post.revision,
        account,
        due,
        Date.now()
      )
  })
  await click('Schedule')
  assert(q('.scheduleDay[aria-pressed=true] .dayEvent .mark'))
  assert.match(q('.scheduleEntry').textContent!, /Field report/)
  q('button[aria-label="Next month"]').click()
  await ready()
  assert.match(q('.calendarToolbar h2').textContent!, /February/)
  assert.equal(doc.querySelector('.scheduleCancel'), null)
  q('button[aria-label="Previous month"]').click()
  await ready()
  q('.scheduleDay:has(.dayEvent)').click()
  await ready()
  await click('Cancel schedule')
  assert.match(q('dialog[open]').textContent!, /Coast/)
  await click('Keep scheduled')
  assert.equal((await f.call('social.scheduleAll', {})).deliveries.length, 1)
  await click('List')
  await click('Cancel schedule')
  await click('Cancel schedule')
  assert.equal((await f.call('social.scheduleAll', {})).deliveries.length, 0)
  await click('Calendar')
  assert.equal(doc.querySelector('.dayEvent'), null)
})

test('Publish Queue deletes blocked jobs directly from the job card and protects non-blocked deliveries', async (t) => {
  let brand = ''
  const blockedId = '00000000-0000-4000-8000-000000000098'
  const verifiedId = '00000000-0000-4000-8000-000000000099'
  const { doc, q, click, ready, f } = await desktop(t, async (f) => {
    brand = (await f.call('workspace.create', { name: 'Cleanup' })).active
    const saved = await f.call('brief.save', {
      ...draftFixture(brand),
      title: 'Note',
      body: 'Body'
    })
    const acc = await f.call('account.add', {
      brand,
      platform: 'xiaohongshu',
      label: 'Cleanup XHS',
      handle: 'cleanup_xhs'
    })
    const now = Date.now()
    f.app.state.db
      .prepare(
        `INSERT INTO deliveries(id,brand,doc,revision,account,binding,engine,identity,instance,due,state,created,error,mode)
         VALUES(?,?,?,?,?,?,?,?,?,?,'blocked',?,'denied','publish')`
      )
      .run(blockedId, brand, saved.id, saved.revision, acc.id, 'b', 'codex', 'i', 'inst-1', now, now)
    f.app.state.db
      .prepare(
        `INSERT INTO deliveries(id,brand,doc,revision,account,binding,engine,identity,instance,due,state,created,mode)
         VALUES(?,?,?,?,?,?,?,?,?,?,'verified',?,'publish')`
      )
      .run(verifiedId, brand, saved.id, saved.revision, acc.id, 'b', 'codex', 'i', 'inst-1', now, now)
  })
  await assert.rejects(f.call('delivery.delete', { brand, id: verifiedId }), /denied/)
  await click('Publish Queue')
  assert(doc.body.textContent?.includes('Blocked before submission'))
  q('.jobHoverActions button[aria-label="Delete job"]').click()
  await ready()
  assert(q('dialog[open][role="alertdialog"]').textContent?.includes('Delete this job?'))
  await click('Cancel')
  assert(!doc.querySelector('dialog[open][role="alertdialog"]'))
  assert(doc.body.textContent?.includes('Blocked before submission'))
  q('.jobHoverActions button[aria-label="Delete job"]').click()
  await ready()
  await click('Delete job')
  assert(!doc.body.textContent?.includes('Blocked before submission'))
  assert.equal((await f.call('social.list', { brand })).jobs.length, 1)
})

test('Content chat workspace manages chat-only content, attaches files into session folder, previews Markdown, and queues full session', async (t) => {
  let scanResult: Output<'agent.scan'> = []
  const { doc, q, enter, click, ready, f } = await desktop(
    t,
    async (f) => {
      const brand = (await f.call('workspace.create', { name: 'Chat' })).active
      await f.call('profile.save', {
        brand,
        provider: 'custom',
        region: 'custom',
        model: 'Local Runner',
        baseUrl: 'http://127.0.0.1:8080/v1',
        protocol: 'chat-completions',
        key: ''
      })
      const fakeCodex = join(f.dir, 'codex')
      writeFileSync(fakeCodex, '#!/bin/sh\nexit 0\n')
      chmodSync(fakeCodex, 0o755)
      const note = join(f.dir, 'notes.md')
      writeFileSync(note, '# Release Notes\n\nShip fast.')
      scanResult = saveInventory(f.app.state.db, [
        { id: 'codex', locations: [fakeCodex], version: '1.0.0' }
      ])
      f.ports.agentPaths = async (_signal, id) => (id === 'codex' ? [fakeCodex] : [])
      f.ports.agentModels = async (id) => ({
        agentId: id,
        defaultModel: 'gpt-6.3-astra',
        defaultLevel: 'high',
        models: [
          {
            id: 'gpt-6.3-astra',
            name: 'GPT-6.3-Astra',
            isDefault: true,
            defaultLevel: 'medium',
            levels: [
              { id: 'low', label: 'Low' },
              { id: 'medium', label: 'Medium' },
              { id: 'high', label: 'High' },
              { id: 'xhigh', label: 'Extra high' }
            ]
          },
          {
            id: 'gpt-6.2-sol',
            name: 'GPT-6.2-Sol',
            defaultLevel: 'low',
            levels: [
              { id: 'low', label: 'Low' },
              { id: 'medium', label: 'Medium' },
              { id: 'high', label: 'High' }
            ]
          }
        ],
        source: '~/.codex/models_cache.json'
      })
      f.ports.selectChatFiles = async () => [note]
      f.ports.planAgent = async (_signal, launch, prompt) => {
        if (prompt.includes('Design a poster')) {
          launch.onArtifact?.({
            name: 'launch-poster.png',
            mime: 'image/png',
            bytes: Buffer.from(
              'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
              'base64'
            )
          })
          return 'Designed a poster for your launch story.'
        }
        return '# Launch Story\n\nCrafted together in **FreeSocial** chat \\(99\\.9%\\).'
      }
    },
    async () => ({ ok: true, result: scanResult })
  )
  await click('Content')
  assert(!doc.body.textContent?.includes('Link folder'))
  assert(!doc.body.textContent?.includes('Add .md files'))
  await click('New chat')
  const picker = () => q('button.chatEnginePicker')
  async function choose(label: string) {
    const row = Array.from(
      doc.querySelectorAll<HTMLButtonElement>('.chatEngineMenu .comboboxOption')
    ).find(
      (el) =>
        (el.querySelector('bdi')?.textContent === label &&
          !el.textContent?.startsWith('Agent default')) ||
        el.textContent?.trim().startsWith(label)
    )
    assert(row && !row.disabled, label)
    row.click()
    await ready()
  }
  assert.equal(doc.querySelectorAll('.ewComposerTrailing [aria-haspopup]').length, 1)
  picker().click()
  await ready()
  await choose('Codex')
  await enter('.chatEngineMenu input', 'custom-model')
  await choose('custom-model')
  assert.equal(doc.querySelector('.chatEngineMenu'), null)
  assert.match(picker().textContent!, /Codex.*custom-model/)
  assert.doesNotMatch(picker().textContent!, /High/)
  picker().click()
  await ready()
  await choose('Local Runner')
  assert.equal(doc.querySelector('.chatEngineMenu'), null)
  assert.match(picker().textContent!, /Local Runner/)
  assert.doesNotMatch(picker().textContent!, /Codex|custom-model/)
  picker().click()
  await ready()
  await choose('Codex')
  await choose('GPT-6.2-Sol')
  assert.equal(q('.chatEngineMenu').getAttribute('aria-label'), 'Reasoning level')
  assert(!q('.chatEngineMenu').textContent?.includes('Extra high'))
  await choose('Medium')
  assert.equal(doc.querySelector('.chatEngineMenu'), null)
  assert.match(picker().textContent!, /Codex.*GPT-6\.2-Sol.*Medium/)
  assert.equal(doc.activeElement, picker())
  picker().click()
  await ready()
  await choose('Codex')
  await choose('GPT-6.3-Astra')
  q('.chatEngineMenu button[aria-label="Back"]').click()
  await ready()
  assert.match(q('.chatEngineMenu [aria-current=true]').textContent!, /GPT-6\.2-Sol/)
  q('.chatEngineMenu input').dispatchEvent(
    new doc.defaultView!.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
  )
  await ready()
  assert.equal(doc.querySelector('.chatEngineMenu'), null)
  assert.match(picker().textContent!, /Codex.*GPT-6\.2-Sol.*Medium/)
  // Attach file via composer + button
  q('button[aria-label="Add files"]').click()
  await ready()
  assert.match(q('.ewAttachmentRail').textContent!, /notes\.md/)
  await enter('textarea[name="chatPrompt"]', 'Draft a launch story for social media')
  q('button[aria-label="Send"]').click()
  await ready()
  assert.match(q('.chatMessages').textContent!, /Crafted together in FreeSocial chat \(99\.9%\)/)
  const brand = (await f.call('workspace.list', {})).active
  const [saved] = await f.call('content.chatList', { brand })
  assert.deepEqual([saved.engine, saved.model, saved.effort], ['codex', 'gpt-6.2-sol', 'medium'])
  // Right column shows the artifact catalog list only; preview drawer stays closed until an artifact is clicked
  assert(doc.querySelector('.artifactsCatalog'))
  assert.equal(doc.querySelector('dialog[open]'), null)
  // Activate Cover mode right in the chat composer to generate & tune a poster cover in chat
  q('button[aria-label="Cover mode"]').click()
  await ready()
  assert(doc.querySelector('button[role="combobox"][aria-label="Composer cover resolution"]'))
  await enter('textarea[name="chatPrompt"]', 'Design a poster')
  q('button[aria-label="Send"]').click()
  await ready()
  const inlineImg = doc.querySelector<HTMLImageElement>('img.chatInlineImage')
  assert(inlineImg && inlineImg.src.startsWith('data:image/png;base64,'))
  assert.equal(doc.querySelector('dialog[open]'), null)
  assert.match(q('.artifactsCatalog').textContent!, /launch-poster\.png/)
  assert.match(q('.artifactsCatalog').textContent!, /Launch Story/)
  assert.match(q('.artifactsCatalog').textContent!, /notes\.md/)
  // Clicking the inline artifact opens the separate preview drawer focused on the poster
  q('button.chatInlineImageBtn').click()
  await ready()
  const previewImg = doc.querySelector<HTMLImageElement>('dialog[open] img.artifactPreviewImage')
  assert(previewImg && previewImg.src.startsWith('data:image/png;base64,'))
  // Closing the preview drawer, then finalizing the cover directly from the inline chat card
  q('dialog[open] button[aria-label="Close"]').click()
  await ready()
  assert.equal(doc.querySelector('dialog[open]'), null)
  const inlineSetCover = Array.from(doc.querySelectorAll('.chatInlineImageCard button')).find((el) =>
    el.textContent?.includes('Set as cover')
  ) as HTMLButtonElement
  assert(inlineSetCover)
  inlineSetCover.click()
  await ready()
  assert.match(q('.chatInlineImageCard').textContent!, /Final cover/)
  // Covers tab shows the finalized platform cover and offers "Design in chat"
  const coversTab = Array.from(doc.querySelectorAll('.artifactsTabGroup [role="tab"]')).find((el) =>
    el.textContent?.includes('Covers')
  ) as HTMLButtonElement
  assert(coversTab)
  coversTab.click()
  await ready()
  assert.match(q('.coversPanel').textContent!, /Portrait 3:4/)
  assert.match(q('.coversPanel').textContent!, /Design in chat/)
  // Switch back to Artifacts tab and click Markdown draft to open its preview in the separate drawer
  const artifactsTab = Array.from(doc.querySelectorAll('.artifactsTabGroup [role="tab"]')).find((el) =>
    el.textContent?.includes('Artifacts')
  ) as HTMLButtonElement
  assert(artifactsTab)
  artifactsTab.click()
  await ready()
  const draftRow = Array.from(doc.querySelectorAll('.artifactsCatalog [role="option"]')).find((el) =>
    el.textContent?.includes('Launch Story')
  ) as HTMLButtonElement
  assert(draftRow)
  draftRow.click()
  await ready()
  assert.match(q('dialog[open] .artifactDrawerBody').textContent!, /Crafted together in FreeSocial chat/)
  q('dialog[open] button[aria-label="Close"]').click()
  await ready()
  assert.equal(doc.querySelector('dialog[open]'), null)
  // Export session package
  f.ports.selectFolder = async () => f.dir
  await click('Export')
  const out = readdirSync(f.dir).find((n) => n.startsWith('FreeSocial-'))
  assert(out)
  assert.match(readFileSync(join(f.dir, out, 'post.md'), 'utf8'), /Designed a poster/)
  // Hand off to Publish Queue and verify conversation artifact multi-select combobox + cover preview strip
  await click('Prepare to publish…')
  assert.match(
    q('dialog[open] button[role="combobox"][aria-label="Content source"]').textContent!,
    /Launch Story/
  )
  assert(doc.querySelector('dialog[open] .queueCoverStrip img.queueCoverStripThumb'))
  const artTrigger = q('dialog[open] button[role="combobox"][aria-label="Conversation artifacts"]')
  assert.match(artTrigger.textContent!, /launch-poster\.png/)
  assert.match(artTrigger.textContent!, /Launch Story/)
  artTrigger.click()
  await ready()
  const artOpts = Array.from(doc.querySelectorAll('dialog[open] .comboboxMenu [role="option"]'))
  assert(artOpts.some((el) => el.textContent?.includes('launch-poster.png')))
  assert(artOpts.some((el) => el.textContent?.includes('transcript.md')))
  // Deselect notes.md and verify selected count updates
  const notesOpt = artOpts.find((el) => el.textContent?.includes('notes.md')) as HTMLButtonElement
  assert(notesOpt)
  notesOpt.click()
  await ready()
  assert.match(q('dialog[open] .contentCompactPreview').textContent!, /2\/4 artifacts/)
  assert.match(q('dialog[open] .contentCompactPreview').textContent!, /Selected conversation artifacts/i)
})

test('Operations Dashboard renders overall account status overview and per-account cards', async (t) => {
  const { doc, q } = await desktop(t, async (f) => {
    const brand = (await f.call('workspace.create', { name: 'CommandCenter' })).active
    await f.call('account.add', {
      brand,
      platform: 'xiaohongshu',
      label: 'Studio XHS',
      handle: 'studio_xhs'
    })
    await f.call('account.add', {
      brand,
      platform: 'douyin',
      label: 'Studio Douyin',
      handle: 'studio_dy'
    })
  })
  assert.match(q('.dashTopBar').textContent!, /Operations Dashboard/)
  assert.equal(doc.querySelector('.dashReleaseCard'), null)
  assert.equal(doc.querySelector('.dashInsightsCard'), null)
  assert.equal(doc.querySelector('.dashSavedProfile'), null)
  assert(doc.querySelector('.dashAudienceCard'))
  assert.match(q('.dashAudienceCard').textContent!, /Account overview/)
  const accountCards = doc.querySelectorAll('.dashAccountCard')
  assert.equal(accountCards.length, 2)
  assert.match(doc.querySelector('.dashAccountGrid')!.textContent!, /Studio XHS/)
  assert.match(doc.querySelector('.dashAccountGrid')!.textContent!, /Studio Douyin/)
  // Unsampled accounts must display '—' for summary fields rather than invented zeros
  assert.deepEqual(
    Array.from(accountCards[0].querySelectorAll('.dashCardMetricCell strong'), (el) => el.textContent),
    ['—', '—', '—', '—']
  )
})

test('Dashboard shows reviewed profile metrics inside each account card with a top-level summary chart', async (t) => {
  const { q, doc, ready, click } = await desktop(t, async (f) => {
    const brand = (await f.call('workspace.create', { name: 'Profiles' })).active
    const { id } = await f.call('account.add', { brand, platform: 'douyin', label: 'Harbor' })
    await f.call('account.bindBrowser', { brand, id, instance: 'desk' })
    const details = {
      name: 'Sample studio',
      publicId: 'sample_studio',
      followers: '3.2万',
      following: '0',
      likes: null,
      posts: '8'
    }
    f.app.state.db
      .prepare(
        `INSERT INTO account_profiles(brand,id,sample,instance,work_id,source,url,revision,observed_at,details,accepted)
      VALUES(?,?,'profile','desk','','dsphere-agent','https://www.douyin.com/user/self?from_tab_name=main','r1',?,?,1)`
      )
      .run(brand, id, Date.now(), JSON.stringify(details))
    // Even two days of post history must not replace confirmed account totals.
    const db = f.app.state.db
    db.prepare(
      `INSERT INTO watches(id,brand,kind,url,account,binding,engine,identity)
      VALUES('saved-post',?,'post','https://example.com/post',?,'desk','local','sample')`
    ).run(brand, id)
    const sample =
      db.prepare(`INSERT INTO samples(id,watch,at,source,url,revision,instance,engine,metrics,items,partial)
      VALUES(?,'saved-post',?,'dsphere-agent','https://example.com/post','r1','desk','local',?,'[]',0)`)
    sample.run('older', Date.now() - 172800000, JSON.stringify({ views: 500 }))
    sample.run('latest', Date.now(), JSON.stringify({ views: 900 }))
    db.prepare(
      `INSERT INTO comments(watch,key,author,body,posted,firstSeen)
      VALUES('saved-post','comment','Reader','Sample','today',?)`
    ).run(Date.now())
  })
  assert.doesNotMatch(q('.dashView').textContent!, /monitor|Trend sources/i)
  assert.equal(doc.querySelector('.dashStackedSvg, .dashAccountSparkWrap'), null)
  assert.equal(q('.dashQuickMetrics .dashMiniStat b').textContent, '1')
  // No top-level per-account table rows; top card displays the aggregate chart
  assert.equal(doc.querySelector('.dashSavedProfile'), null)
  assert.equal(q('.dashHeroStat').textContent, '32,000')
  assert(doc.querySelector('.dashBreakdownChart'))
  const card = q('.dashAccountCard')
  await t.test('one logo identifies the entire saved profile card', () =>
    checkDashboardIdentity(card, 'en')
  )
  assert.deepEqual(
    Array.from(card.querySelectorAll('.dashCardMetricCell strong'), (element) => element.textContent),
    ['3.2万', '0', '—', '8']
  )
  assert(card.querySelector('time'))
  card.click()
  await ready()
  assert.match(q('.centerPanel').textContent!, /Harbor/)
  assert.match(q('.profileTotals').textContent!, /3.2万/)
  await click('Dashboard')
  await click('Settings')
  await click('简体中文')
  await click('控制台')
  assert.match(q('.dashAccountCard').textContent!, /粉丝/)
  assert.doesNotMatch(q('.dashView').textContent!, /监测|趋势来源|监控/)
  checkDashboardIdentity(q('.dashAccountCard'), 'zh-CN')
})

test('Settings shares appearance and language across desktop pages', async (t) => {
  const { doc, q, click, menu } = await desktop(t)
  const storage = doc.defaultView!.localStorage
  await menu('settings')
  assert.equal(q('.appSettings h1').textContent, 'Settings')
  await click('Dark')
  assert(doc.body.hasAttribute('data-ds-dark-theme'))
  await click('Dashboard')
  assert.equal(storage.getItem('freesocial:theme'), 'dark')
  await click('Tray off')
  assert.equal(q('[aria-labelledby="appearanceTitle"] [aria-pressed=true]').textContent, 'Dark')
  await click('简体中文')
  assert.equal(doc.documentElement.lang, 'zh-CN')
  assert.equal(q('.appSettings h1').textContent, '设置')
  await click('浅色')
  assert(!doc.body.hasAttribute('data-ds-dark-theme'))
  await click('跟随系统')
  assert.equal(storage.getItem('freesocial:theme'), 'system')
  await click('English')
  assert.equal(doc.documentElement.lang, 'en')
})

test('dashboard growth reads accepted daily profiles and keeps all four charts on the same date', async (t) => {
  const { doc, q, ready, click, menu } = await desktop(t, async (f) => {
    const brand = (await f.call('workspace.create', { name: 'Growth' })).active
    await f.call('account.add', { brand, platform: 'douyin', label: 'Other' })
    const { id } = await f.call('account.add', { brand, platform: 'douyin', label: 'Harbor' })
    await f.call('account.bindBrowser', { brand, id, instance: 'desk' })
    const insert = f.app.state.db
      .prepare(`INSERT INTO account_profiles(brand,id,sample,instance,work_id,source,url,revision,observed_at,details,accepted)
    VALUES(?,?,?,'desk','','dsphere-agent','https://www.douyin.com/user/self?from_tab_name=main','r1',?,?,?)`)
    const now = new Date()
    for (const [offset, followers, accepted] of [
      [-12, 10, 1],
      [-1, 12, 1],
      [0, 15, 1],
      [0, 19, 0]
    ] as const) {
      insert.run(
        brand,
        id,
        'sample' + followers,
        new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, 0).getTime(),
        JSON.stringify({
          name: 'Studio',
          publicId: 'studio',
          followers: String(followers),
          following: '0',
          likes: null,
          posts: String(followers + 2)
        }),
        accepted
      )
    }
  })
  const readings = () =>
    Array.from(doc.querySelectorAll('.growthTile strong'), (node) => node.textContent)
  const change = () => q('.growthTile[data-metric="followers"] .dashDeltaPill').textContent
  await ready()
  assert(q('.growthCard .comboboxTrigger .mark'))
  assert.equal(q('.growthCard .identity bdi').textContent, 'Harbor')
  assert.deepEqual(readings(), ['15', '0', '—', '17'])
  assert.equal(change(), '+5')
  await click('7D')
  assert.equal(change(), '+3')
  const plot = q('.growthPlot')
  plot.dispatchEvent(new doc.defaultView!.KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))
  await ready()
  assert.deepEqual(readings(), ['12', '0', '—', '14'])
  await click('90D')
  assert.equal(change(), '+5')
  await menu('locale')
  assert.match(q('.growthCard').textContent!, /账号增长/)
  q('.growthCard .comboboxTrigger').click()
  await ready()
  const other = Array.from(doc.querySelectorAll<HTMLElement>('.growthCard [role=option]')).find((b) =>
    b.textContent?.includes('Other')
  )
  assert(other)
  other.click()
  await ready()
  assert.equal(doc.querySelector('.growthPlot'), null)
  assert.match(q('.growthMessage').textContent!, /同步/)
})

test('Sync posts shows a live timeline and retries with the same selections', async (t) => {
  let release!: () => void
  const collecting = new Promise<void>((resolve) => {
    release = resolve
  })
  let attempts = 0
  let activePage = ''
  const postURL = 'https://www.douyin.com/video/123456'
  const opens: string[] = []
  let inventory: Output<'agent.scan'> = []
  const { q, click, ready, doc } = await desktop(
    t,
    async (f) => {
      const brand = (await f.call('workspace.create', { name: 'Sync drawer' })).active
      const { id } = await f.call('account.add', { brand, platform: 'douyin', label: 'North' })
      await f.call('account.bindBrowser', { brand, id, instance: 'desk' })
      const exe = join(f.dir, process.platform === 'win32' ? 'codex.exe' : 'codex')
      writeFileSync(exe, 'fixture')
      f.ports.agentPaths = async () => [exe]
      f.ports.approve = async () => true
      f.ports.detect = async () => ({ status: 'online', instances: [{ id: 'desk', name: 'Desk' }] })
      f.ports.planAgent = async (_signal, _launch, prompt) =>
        JSON.stringify({ choice: prompt.includes('"choices":["open"') ? 'open' : 'collect' })
      f.ports.session = async (_signal, _instance, run) =>
        run(async (method, args) => {
          if (method === 'page.open') {
            activePage = String(args.url)
            opens.push(activePage)
          }
          const page = {
            pageContextId: 'feed',
            revision: 'r1',
            url: activePage
          }
          if (method === 'browser.sessions.list') return { status: 'signed-in' }
          if (method === 'page.open') return { pageContextId: 'feed', url: 'about:blank' }
          if (method === 'page.wait') return { pageContextId: 'feed', until: 'settled', outcome: 'met' }
          if (method === 'page.observe' && activePage === postURL)
            return {
              ...page,
              dom: {
                content: '<article><a href="/user/North">North</a><p>91 播放</p><p>0 评论</p></article>'
              }
            }
          if (method === 'page.observe')
            return args.observationMode === 'compact'
              ? page
              : { ...page, dom: { content: '<a href="/video/123456">A new post</a>' } }
          if (method === 'page.visual.observe') return '/9j/2Q=='
          if (method === 'page.find') return { revision: 'r1', matches: [{ target: { id: 'row' } }] }
          if (method === 'wizard.collect') {
            await collecting
            const URL = ++attempts === 1 ? 'https://example.org/other' : '/video/123456'
            return { outcome: 'completed', rows: [{ Title: 'A new post', URL, Likes: '12' }] }
          }
          return {}
        })
      inventory = saveInventory(f.app.state.db, [{ id: 'codex', locations: [exe], version: null }])
      await f.call('automation.bind', { brand, engine: 'codex', instance: 'desk' })
    },
    async () => ({ ok: true, result: inventory })
  )
  await click('Posts')
  await ready()
  await click('Sync posts')
  assert.match(q('dialog [aria-label="Sync engine"]').textContent!, /Codex/)
  assert.doesNotMatch(q('dialog').textContent!, /Agent settings|Models|Scan agents/)
  const submit = doc.querySelector<HTMLButtonElement>('dialog .drawerActions .primary')
  assert(submit && !submit.disabled)
  assert.match(submit.textContent!, /Sync via DSphere/)
  await click('Sync via DSphere')
  async function until(selector: string) {
    for (let i = 0; i < 80 && !doc.querySelector(selector); i++) await delay(15)
    return q(selector)
  }
  const panel = await until('.syncPanel')
  await until('.syncPanel [data-step="collect"][aria-current="step"]')
  assert.match(q('.syncPanel [aria-current="step"]').textContent!, /Read titles, links and likes/)
  assert.match(panel.textContent!, /Stop sync/)
  assert.equal(
    (await until('.syncPanel .openingScreen img')).getAttribute('src'),
    'data:image/jpeg;base64,/9j/2Q=='
  )
  assert.match(q('.syncPanel .openingPreview').textContent!, /Live/)
  release()
  assert.match(
    (await until('.syncPanel .openingResult.failed')).textContent!,
    /Check links and remove duplicates/
  )
  assert(!doc.querySelector('.syncPanel .openingScreen img'))
  await click('Try again')
  assert.match((await until('.syncPanel .openingResult.success')).textContent!, /Synced 1 post/)
  assert.doesNotMatch(q('.syncPanel .openingPreview').textContent!, /Live/)
  assert.equal(doc.querySelectorAll('.syncPanel .openingTimeline .openSuccess').length, 9)
  await click('Done')
  assert.match((await until('.postName')).textContent!, /A new post/)
  q('.postName').click()
  await ready()
  assert.match(q('.postMetrics').textContent!, /Views91/)
  const before = opens.length
  await click('Refresh metrics')
  await until('.syncPanel .openingResult.success')
  assert.equal(doc.querySelector('dialog [role="combobox"]'), null)
  assert.deepEqual(opens.slice(before), [postURL])
  await click('Done')
  assert.match(q('.postMetrics').textContent!, /Comments0/)
})

async function prepareComments(f: ReturnType<typeof fixture>) {
  const brand = (await f.call('workspace.create', { name: 'Articles' })).active
  const engine = await f.call('profile.save', {
    brand,
    region: 'custom',
    provider: 'custom',
    protocol: 'chat-completions',
    model: 'draft-model',
    key: '',
    baseUrl: 'http://127.0.0.1:38129/v1'
  })
  const db = f.app.state.db
  for (const label of ['North', 'South']) {
    const { id } = await f.call('account.add', { brand, platform: 'douyin', label })
    await f.call('account.bindBrowser', { brand, id, instance: 'desk' })
    const feed = 'https://creator.douyin.com/creator-micro/content/manage'
    db.prepare(
      "INSERT INTO watches(id,brand,kind,url,account,binding,engine,identity) VALUES(?,?,'account',?,?,'binding','agent','model')"
    ).run(label, brand, feed, id)
    db.prepare(
      `INSERT INTO samples(id,watch,at,source,url,revision,instance,engine,metrics,items,partial)
      VALUES(?,?,?,'dsphere-agent',?,'r','desk','agent','{}',?,0)`
    ).run(
      label,
      label,
      Date.now(),
      feed,
      JSON.stringify([
        { url: 'https://www.douyin.com/video/123456', topic: label + ' news', volume: '0' }
      ])
    )
    db.prepare("UPDATE watch_days SET work_id='' WHERE sample=?").run(label)
    const post = 'https://www.douyin.com/video/123456'
    const watch = randomUUID()
    db.prepare(
      "INSERT INTO watches(id,brand,kind,url,account,binding,engine,identity) VALUES(?,?,'post',?,?,'binding','agent','model')"
    ).run(watch, brand, post, id)
    db.prepare(
      `INSERT INTO samples(id,watch,at,source,url,revision,instance,engine,metrics,items,partial)
        VALUES(?,?,?,'dsphere-agent',?,'r','desk','agent','{"comments":5}','[]',1)`
    ).run(watch, watch, Date.now(), post)
    const comment = {
      author: label + ' reader',
      body: 'Enjoyed the article',
      posted: 'Today',
      remoteId: '1'
    }
    db.prepare("UPDATE watch_days SET work_id='', captured_comments=? WHERE sample=?").run(
      JSON.stringify([comment]),
      watch
    )
    db.prepare(
      "INSERT INTO comments(watch,key,author,body,posted,firstSeen) VALUES(?,'id:1',?,?,?,?)"
    ).run(watch, comment.author, comment.body, comment.posted, Date.now())
  }
  db.prepare('UPDATE samples SET engine=?').run(engine)
}
test('Posts opens a bilingual subpage with scoped comments and restores the filtered list', async (t) => {
  let reviewed = ''
  let approveDraft = false
  const previousFetch = global.fetch
  t.after(() => {
    global.fetch = previousFetch
  })
  global.fetch = async (_, init) => {
    const input = JSON.parse(String(init?.body)).messages[0].content
    assert.match(input, /South news/)
    assert.match(input, /Enjoyed the article/)
    assert.doesNotMatch(input, /North news/)
    return Response.json({ choices: [{ message: { content: 'Suggested reply' } }] })
  }
  const { q, doc, click, ready, enter, menu } = await desktop(t, async (f) => {
    await prepareComments(f)
    f.ports.approve = async (approval) => {
      if (approval.purpose === 'reply') reviewed = approval.description
      return approval.purpose === 'reply-draft' && approveDraft
    }
  })
  await click('Posts')
  await ready()
  assert.equal(doc.querySelectorAll('.postGroup .identity .mark').length, 2)
  await enter('.postsFilter input[type=search]', 'South news')
  assert.equal(doc.querySelectorAll('.postName').length, 1)
  assert.equal(q('.postGroup .identity bdi').textContent, 'South')
  q('.postName').click()
  await ready()
  assert.equal(doc.querySelector('dialog, .postsView'), null)
  assert.equal(q('.postDetails .postLink').textContent, 'https://www.douyin.com/video/123456')
  assert.match(q('.postMetrics').textContent!, /Likes0/)
  assert.match(q('.postMetrics').textContent!, /Comments5/)
  assert.equal(q('.postComments li .identity bdi').textContent, 'South reader')
  assert.equal(doc.querySelectorAll('.postComments li .identity .mark').length, 1)
  await click('Reply')
  assert.match(q('dialog').textContent!, /South reader/)
  assert.match(q('dialog').textContent!, /Enjoyed the article/)
  assert.equal(
    doc.querySelectorAll('dialog .row .identity .mark, dialog .info .identity .mark').length,
    2
  )
  assert.equal(doc.activeElement, q('dialog textarea'))
  assert.equal((q('dialog .primary') as HTMLButtonElement).disabled, true)
  await enter('dialog textarea', 'Test draft')
  const reply = q('dialog textarea') as HTMLTextAreaElement
  const consent = q('dialog .consent input') as HTMLInputElement
  await click('Generate reply')
  assert.equal(reply.value, 'Test draft')
  approveDraft = true
  consent.click()
  await ready()
  await click('Generate reply')
  assert.equal(reply.value, 'Suggested reply')
  assert.equal(consent.checked, false)
  assert.equal(reviewed, '')
  assert.equal((q('dialog .primary') as HTMLButtonElement).disabled, true)
  await click('Restore previous text')
  assert.equal(reply.value, 'Test draft')
  await click('Generate reply')
  await click('Regenerate')
  await enter('dialog textarea', 'Edited reply')
  consent.click()
  await ready()
  await click('Review reply…')
  assert.equal(reviewed, 'Edited reply')
  assert.equal(reply.value, 'Edited reply')
  assert.equal(consent.checked, false)
  await click('Cancel')
  assert.match(q('.postComments').textContent!, /Mark read/)
  await enter('.postComments input', 'North')
  assert.match(q('.postComments').textContent!, /No matching/)
  await enter('.postComments input', 'article')
  await click('Unread (1)')
  await click('Mark read')
  await enter('.postComments input', '')
  assert.match(q('.postComments').textContent!, /No unread comments/)
  q('.postBack').click()
  await ready()
  assert.equal((q('.postsFilter input[type=search]') as HTMLInputElement).value, 'South news')
  assert.equal(doc.activeElement, q('.postName'))
  await enter('.postsFilter input[type=search]', '')
  q('.postsFilter [role=combobox]').click()
  await ready()
  const north = Array.from(doc.querySelectorAll<HTMLElement>('.postsFilter [role=option]')).find(
    (option) => option.textContent?.includes('North')
  )
  assert(north)
  north.click()
  await ready()
  assert.equal(doc.querySelectorAll('.postGroup').length, 1)
  assert.equal(q('.postGroup .identity bdi').textContent, 'North')
  await click('Sync posts')
  await ready()
  assert.match(q('dialog').textContent!, /Sync via DSphere/)
  assert.match(q('dialog').textContent!, /North/)
  assert.doesNotMatch(q('dialog').textContent!, /Discover|Feed URL|Monitoring engine/)
  q('dialog .drawerTitle button').click()
  await ready()
  await menu('locale')
  assert.equal(q('.postsView h1').textContent, '已发布内容')
  assert.match(q('.postsView .heading').textContent!, /同步作品/)
  q('.postName').click()
  await ready()
  assert.equal(q('.postDetails h1').textContent, '内容详情')
  assert.equal(q('.postComments li .identity bdi').textContent, 'North reader')
  assert.match(q('.postComments').textContent!, /标为已读/)
  await click('回复')
  assert.match(q('dialog').textContent!, /生成回复/)
  assert.equal((q('dialog textarea') as HTMLTextAreaElement).value, '')
  assert.match(q('dialog').textContent!, /North reader/)
  await click('取消')
})

test('reply panel tracks generation, one thread and verified delivery without touching the live browser', async (t) => {
  const previous = global.fetch
  t.after(() => {
    global.fetch = previous
  })
  let draftDone!: () => void
  const draftGate = new Promise<void>((resolve) => {
    draftDone = resolve
  })
  let sendDone!: () => void
  const sendGate = new Promise<void>((resolve) => {
    sendDone = resolve
  })
  let sends = 0
  let mode: 'failed' | 'uncertain' | 'ok' = 'failed'
  global.fetch = async (_, init) => {
    const request = JSON.parse(String(init?.body))
    const choices = request.response_format?.json_schema.schema.properties.choice.enum
    if (!choices) await draftGate
    const content = choices ? JSON.stringify({ choice: choices[0] }) : 'Thanks for reading!'
    return Response.json({ choices: [{ message: { content } }] })
  }
  const { click, ready, doc, q, enter, menu, f } = await desktop(t, async (f) => {
    await prepareComments(f)
    f.ports.approve = async () => true
    const url = 'https://www.douyin.com/video/123456'
    const view = { url, revision: 'r1', pageContextId: 'tab', authentication: { status: 'no-wall' } }
    f.ports.session = async (_, instance, run) =>
      run(async (method, args) => {
        assert.equal(instance, 'desk')
        if (method === 'browser.sessions.list')
          return {
            sessions: [
              {
                session: { kind: 'default' },
                sites: [
                  {
                    site: 'douyin.com',
                    state: 'signed-in',
                    accountLabel: mode === 'ok' ? 'North' : 'South'
                  }
                ]
              }
            ]
          }
        if (method === 'page.open' || method === 'page.observe') return view
        if (method === 'page.visual.observe') return 'YWJj'
        if (method === 'page.script') {
          const input = args.input as { stage: string }
          if (input.stage === 'open' && mode === 'failed') return { value: 'duplicate', final: view }
          if (input.stage === 'send') {
            sends++
            await sendGate
            if (mode === 'uncertain') throw Error('lost receipt')
          }
          return {
            value: { open: 'opened', input: 'typed', send: 'submitted', verify: 'verified' }[
              input.stage
            ],
            final: view
          }
        }
        return {}
      })
  })
  await click('Posts')
  await ready()
  await enter('.postsFilter input[type=search]', 'South news')
  q('.postName').click()
  await ready()
  await click('Reply')
  await enter('dialog textarea', 'Original text')
  await click('Generate reply')
  assert.equal(q('.replyProgress [aria-current=step]').dataset.step, 'generate')
  assert.equal(doc.querySelector('.openingScreen'), null)
  await click('Stop drafting')
  draftDone()
  async function waitForEditor() {
    for (let i = 0; i < 40 && doc.querySelector('.replyProgress'); i++) await ready()
    assert(!doc.querySelector('.replyProgress'), q('dialog').textContent!)
  }
  await waitForEditor()
  assert.equal((q('dialog textarea') as HTMLTextAreaElement).value, 'Original text')
  await click('Generate reply')
  await waitForEditor()
  assert.equal((q('dialog textarea') as HTMLTextAreaElement).value, 'Thanks for reading!')
  async function send() {
    q('dialog .consent input').click()
    await ready()
    await click('Review reply…')
    await ready()
  }
  await send()
  assert.match(q('.replyProgress [role=alert]').textContent!, /Find the original comment/)
  assert.equal(sends, 0)
  await click('Back to editor')
  assert.equal((q('dialog textarea') as HTMLTextAreaElement).value, 'Thanks for reading!')
  mode = 'uncertain'
  await send()
  assert.equal(q('.replyProgress [aria-current=step]').dataset.step, 'send')
  assert.match(q('.replyProgress img').getAttribute('src')!, /YWJj/)
  assert.doesNotMatch(q('.openingActions').textContent!, /Stop reply/)
  assert.equal((q('dialog .drawerTitle button') as HTMLButtonElement).disabled, true)
  sendDone()
  await ready()
  assert.match(q('.replyProgress [role=alert]').textContent!, /Delivery unconfirmed/)
  assert.doesNotMatch(q('.openingActions').textContent!, /Retry|Back to editor/)
  assert.equal(doc.querySelector('.replyProgress img'), null)
  await click('Done')
  assert.equal(sends, 1)
  assert.match(q('.postComments').textContent!, /Mark read/)
  q('.postBack').click()
  await ready()
  await enter('.postsFilter input[type=search]', 'North news')
  q('.postName').click()
  await ready()
  mode = 'ok'
  await click('Reply')
  await enter('dialog textarea', 'Second thread reply')
  await send()
  assert.match(q('.replyProgress .success').textContent!, /sent and verified/)
  assert.equal(q('.replyProgress [data-step=save] .openSuccess').tagName.toLowerCase(), 'svg')
  assert.equal(sends, 2)
  await click('Done')
  assert.doesNotMatch(q('.postComments').textContent!, /Mark read/)
  await menu('locale')
  f.app.state.db.exec(
    "CREATE TRIGGER fail_read BEFORE UPDATE OF seen ON comments BEGIN SELECT RAISE(ABORT,'failed'); END"
  )
  await click('回复')
  await enter('dialog textarea', '感谢！')
  q('dialog .consent input').click()
  await ready()
  await click('审核回复…')
  await ready()
  assert.match(q('.replyProgress').textContent!, /回复进度/)
  assert.match(q('.replyProgress .attention').textContent!, /回复已发送 · 未能更新已读状态/)
  assert.doesNotMatch(q('.replyProgress .openingActions').textContent!, /重试|返回编辑/)
  await click('完成')
})

test('video setup and script editing use branded drawers and preserve bilingual content', async (t) => {
  const { click, enter, doc, q, f } = await desktop(t)
  await click('Agents & models')
  await click('Video models')
  assert(q('#engine-panel-video .identity svg.mark'))
  assert.match(q('#engine-panel-video').textContent!, /Seedream 4.5/)
  await click('Set up key')
  assert.match(q('dialog.drawer').textContent!, /doubao-seedream-4-5-251128/)
  await enter('dialog.drawer input[type=password]', 'fixture-secret')
  await click('Save key')
  assert(!doc.body.textContent?.includes('fixture-secret'))
  await click('Manage key')
  assert.equal((q('dialog input[type=password]') as HTMLInputElement).value, '')
  await click('Cancel')
  await click('Content')
  await click('Video Studio')
  await click('New video')
  // Native playback and canvas output are exercised by scripts/video-smoke.mjs.
  Object.defineProperty(doc.defaultView!.HTMLCanvasElement.prototype, 'getContext', {
    value: () => null
  })
  await enter('dialog.drawer input', 'Morning')
  await enter('dialog.drawer textarea', 'Dawn\n日出')
  await click('Split by line')
  assert.match(q('dialog').textContent!, /日出/)
  await click('Use storyboard')
  assert(q('dialog .identity svg.mark'))
  await click('Later')
  await click('Generate reference')
  assert.equal((q('.imagePrompt') as HTMLTextAreaElement).value, 'Dawn')
  await enter('.imagePrompt', '流动的云')
  await click('Save & generate image')
  assert.equal((q('.imagePrompt') as HTMLTextAreaElement).value, '流动的云')
  await click('Use shot direction')
  assert.equal((q('.imagePrompt') as HTMLTextAreaElement).value, 'Dawn')
  await click('Save project')
  const orig = globalThis.fetch
  t.after(() => {
    globalThis.fetch = orig
  })
  let submissions = 0
  f.ports.approve = async (a) => a.purpose === 'video-take' && a.description.startsWith('Dawn')
  globalThis.fetch = async (_, options) => {
    if (options?.method === 'POST') {
      submissions++
      return Response.json({ id: 'cgt-test' })
    }
    return Response.json({ id: 'cgt-test', model: 'doubao-seedance-2-0-260128', status: 'running' })
  }
  await click('Save & generate take')
  assert.match(q('dialog .cutTask').textContent!, /Queued/)
  await click('Stop checks')
  await click('Check task')
  for (let i = 0; i < 50 && !q('dialog .cutTask').textContent?.includes('Generating'); i++)
    await delay(10)
  assert.match(q('dialog .cutTask').textContent!, /Generating/)
  assert.equal(submissions, 1)
  await click('Cancel')
  const brand = (await f.call('workspace.list', {})).active
  assert.equal((await f.call('video.list', { brand })).projects[0].cut.shots[0].caption, '日出')
  await click('Settings')
  await click('简体中文')
  await click('内容库')
  if (!doc.body.textContent?.includes('新建视频')) await click('视频创作')
  await click('新建视频')
  assert.match(q('dialog.drawer').textContent!, /按行分镜/)
  await enter('dialog.drawer input', '海边')
  await enter('dialog.drawer textarea', '晨光')
  await click('按行分镜')
  await click('使用分镜')
  await click('生成参考图')
  assert.equal((q('.imagePrompt') as HTMLTextAreaElement).value, '晨光')
  assert.match(q('dialog.drawer').textContent!, /保存并生成图片/)
  await click('批量生成')
  await click('选择角色')
  assert.equal(q('.characterRefs [role=combobox]').getAttribute('aria-label'), '角色参考图')
  assert(q('.characterRefs [role=combobox]').hasAttribute('disabled'))
  await click('收起参考图')
  assert.match(q('.batchSteps').textContent!, /生成全部图片/)
  assert.equal(q('.batchSteps button:last-child').hasAttribute('disabled'), false)
  assert.equal(q('.batchSteps > div:last-child button').hasAttribute('disabled'), true)
  await click('生成全部图片')
  assert.equal(submissions, 1)
})
