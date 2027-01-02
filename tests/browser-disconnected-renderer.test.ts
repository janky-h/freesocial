import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { JSDOM } from 'jsdom'
import type { BrowserStatus, Event as DesktopEvent } from '../src/shared/types'
import { fixture } from './support'

test('setup and dashboard explain an open but disconnected browser without offering launch', async (t) => {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'Desk' })).active
  const state = (status: string): BrowserStatus => ({ status, installation: 'detected', instances: [] })
  let current = state('browser-running-disconnected')
  let launches = 0
  f.ports.detect = async () => current
  f.ports.launchBrowser = async () => {
    launches++
    return current
  }
  const dom = new JSDOM('<html><body><div id="root"></div></body></html>', {
    runScripts: 'outside-only',
    url: 'https://offline.invalid/'
  })
  const w = dom.window
  t.after(() => w.close())
  const listeners = new Set<(e: DesktopEvent) => void>()
  f.app.state.changed = () => listeners.forEach((l) => l({ type: 'changed', brand }))
  Object.assign(w, {
    social: {
      dirty: () => {},
      close: () => {},
      cancel: () => {},
      respondConfirm: () => {},
      on: (l: (e: DesktopEvent) => void) => {
        listeners.add(l)
        return () => listeners.delete(l)
      },
      call: (op: string, data: unknown) => f.app.dispatch({ op, v: 1, data })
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
  Object.defineProperty(doc, 'hidden', { value: false })
  const until = async <T>(find: () => T | null | undefined | false, what: string): Promise<T> => {
    for (let i = 0; i < 150; i++) {
      await delay(15)
      const hit = doc.querySelector('[aria-busy=false]') && find()
      if (hit) return hit
    }
    assert.fail(what + ' · ' + doc.body.textContent?.slice(0, 800))
  }
  const button = (text: string, scope = 'body') =>
    until(
      () =>
        [...doc.querySelectorAll<HTMLButtonElement>(scope + ' button')].find(
          (b) => b.textContent?.trim() === text
        ),
      text
    )
  const summary = (text: string) =>
    until(() => {
      const body = doc.querySelector('.browserSummary')?.textContent
      return body?.includes(text) && body
    }, text)
  const refresh = (status: string) => {
    current = state(status)
    w.dispatchEvent(new w.Event('focus'))
  }

  ;(await button('Open, not connected', '.dashStatusStrip')).click()
  assert.match(await summary('device restriction'), /DSphere Browser is open/)
  assert.doesNotMatch(doc.body.textContent!, /Launch DSphere|Open DSphere Browser|Check connection|MCP/)
  refresh('browser-state-unknown')
  assert.match(await summary('Status unclear'), /device restriction/)
  assert.doesNotMatch(doc.body.textContent!, /Launch DSphere|Open DSphere Browser/)

  await f.call('workspace.language', { locale: 'zh-CN' })
  listeners.forEach((l) => l({ type: 'changed', brand }))
  refresh('browser-running-disconnected')
  assert.match(await summary('已打开，未连接'), /设备使用受限/)
  assert.doesNotMatch(doc.body.textContent!, /启动 DSphere 浏览器/)
  await button('已打开，未连接', 'header')
  assert.equal(launches, 0)

  // A launch request that finds the browser already open reports that instead of a launch.
  refresh('offline')
  const launch = await button('启动 DSphere 浏览器')
  current = state('browser-running-disconnected')
  launch.click()
  await summary('已打开，未连接')
  assert.doesNotMatch(doc.body.textContent!, /已请求启动/)
  assert.equal(launches, 0)
})
