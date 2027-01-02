import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { JSDOM } from 'jsdom'
import { setTimeout as delay } from 'node:timers/promises'
import {
  formatApprovalPrompt,
  formatProviderConfirmPrompt,
  formatWorkConfirmPrompt,
  stripMarkdown
} from '../src/main/confirm'
import { fixture } from './support'
import type { Event as DesktopEvent } from '../src/shared/types'

test('confirm prompt formatters clean raw CLI paths, markdown, and pair platform/engine identity', () => {
  const approval = formatApprovalPrompt(
    {
      purpose: 'publish',
      platform: 'douyin',
      engine:
        '/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex, /Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex',
      engineKey: 'codex, codex',
      target: '1 accounts',
      destination:
        'https://creator.douyin.com/creator-micro/content/upload\nhttps://creator.douyin.com/creator-micro/content/upload',
      description: 'raw fallback',
      summary: {
        source: 'Cybersecurity Market 2007 · 1 artifacts: Markdown draft',
        targets: [
          {
            label: 'dsphere',
            platform: 'douyin',
            mode: 'publish',
            schedule: '1/21/2027, 1:26:00 AM'
          }
        ],
        preview:
          '## Summary\nDesigned a **2017 Global Cybersecurity Market** poster with `key figures` and [source](https://example.com).'
      }
    },
    'en'
  )

  assert.equal(approval.title, 'Approve public delivery?')
  assert.equal(approval.platform, 'douyin')
  assert.equal(approval.tone, 'primary')
  assert.equal(approval.confirmLabel, 'Approve')
  assert.equal(approval.cancelLabel, 'Cancel')
  assert.equal(approval.targets?.length, 1)
  assert.equal(approval.targets?.[0].label, 'dsphere')
  assert.equal(approval.targets?.[0].badge, 'Public')
  const engineRow = approval.details?.find((row) => row.label === 'Engine')
  assert.equal(engineRow?.value, 'Codex')
  assert.equal(engineRow?.tool, 'codex')
  const destRow = approval.details?.find((row) => row.label === 'Destination')
  assert.equal(destRow?.value, 'https://creator.douyin.com/creator-micro/content/upload')
  assert.equal(destRow?.mono, true)
  assert.ok(approval.preview && !approval.preview.includes('**') && !approval.preview.includes('##'))
  assert.match(approval.preview, /2017 Global Cybersecurity Market/)
  assert.match(approval.preview, /key figures/)

  // Legacy binary-only approval without engineKey still maps to Codex
  const legacy = formatApprovalPrompt(
    {
      purpose: 'agent',
      target: '',
      destination: '',
      engine: '/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex',
      description: 'Draft **copy**'
    },
    'zh-CN'
  )
  assert.equal(legacy.title, '发送文稿给本地智能体？')
  assert.equal(legacy.tool, 'codex')
  assert.equal(legacy.details?.[0].value, 'Codex')
  assert.equal(legacy.preview, 'Draft copy')

  const work = formatWorkConfirmPrompt('dsphere\nUpdated remark', 'douyin', 'en')
  assert.equal(work.platform, 'douyin')
  assert.equal(work.details?.[0].platform, 'douyin')
  assert.equal(work.details?.[1].value, 'Updated remark')

  const provider = formatProviderConfirmPrompt('test', 'api.openai.com', 'gpt-4.1', 'en')
  assert.equal(provider.title, 'Send a test request?')
  assert.equal(provider.details?.[0].model, 'gpt-4.1')
  assert.equal(provider.details?.[0].provider, 'openai')
  assert.equal(provider.details?.[1].value, 'api.openai.com')

  assert.equal(stripMarkdown('**bold** _italic_ `code`'), 'bold italic code')
})

test('shared ConfirmDialog handles IPC approval while busy and replaces native confirm in Setup', async (t) => {
  const listeners = new Set<(event: DesktopEvent) => void>()
  const replies: Array<{ id: string; accepted: boolean }> = []
  let nativeConfirmCalled = false

  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'Studio' })).active
  await f.call('profile.save', {
    brand,
    provider: 'custom',
    region: 'custom',
    model: 'gpt-4.1',
    baseUrl: 'https://api.openai.com/v1',
    protocol: 'chat-completions',
    key: 'sk-test-secret-key'
  })

  // Route ports.confirm through the IPC confirm event to verify live busy-state approval!
  const pending = new Map<string, (accepted: boolean) => void>()
  f.ports.confirm = (action, host, model) =>
    new Promise<boolean>((resolve) => {
      const id = 'ipc-confirm-1'
      pending.set(id, resolve)
      const prompt = formatProviderConfirmPrompt(action, host, model, 'en')
      for (const notify of listeners) notify({ type: 'confirm', id, prompt })
    })

  const dom = new JSDOM('<html><body><div id="root"></div></body></html>', {
    runScripts: 'outside-only',
    url: 'https://offline.invalid/'
  })
  const w = dom.window
  t.after(() => w.close())
  Object.assign(w, {
    confirm: () => {
      nativeConfirmCalled = true
      return true
    },
    social: {
      dirty: () => {},
      close: () => {},
      cancel: (id?: string) => f.app.cancel(id),
      respondConfirm: (id: string, accepted: boolean) => {
        replies.push({ id, accepted })
        const resolve = pending.get(id)
        if (resolve) {
          pending.delete(id)
          resolve(accepted)
        }
      },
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

  // Navigate to Agents & models -> LLM providers
  const navBtn = Array.from(doc.querySelectorAll('button')).find(
    (b) => b.textContent?.trim() === 'Agents & models'
  )
  assert(navBtn)
  navBtn.click()
  await waitFor(() => doc.body.textContent?.includes('LLM providers') ?? false, 'engines page')

  const providersTab = Array.from(doc.querySelectorAll<HTMLButtonElement>('button[role=tab]')).find(
    (b) => b.textContent?.includes('LLM providers')
  )
  assert(providersTab)
  providersTab.click()
  await waitFor(() => doc.body.textContent?.includes('gpt-4.1') ?? false, 'saved profile row')

  // 1. Click "Test" on the saved profile -> runs while busy=true -> IPC confirm dialog opens!
  const testBtn = Array.from(doc.querySelectorAll('button')).find(
    (b) => b.textContent?.trim() === 'Test'
  )
  assert(testBtn)
  testBtn.click()

  await waitFor(() => !!doc.querySelector('dialog.confirmDialog[open]'), 'IPC confirm dialog')
  const ipcDialog = doc.querySelector<HTMLDialogElement>('dialog.confirmDialog[open]')!
  assert.match(ipcDialog.textContent || '', /Send a test request\?/)
  assert.match(ipcDialog.textContent || '', /gpt-4\.1/)
  assert.match(ipcDialog.textContent || '', /api\.openai\.com/)

  // Cancel button MUST NOT be disabled even though main workspace is busy!
  const cancelBtn = ipcDialog.querySelector<HTMLButtonElement>('button[data-cancel]')!
  assert.equal(cancelBtn.disabled, false)
  cancelBtn.click()

  await waitFor(() => !doc.querySelector('dialog.confirmDialog[open]'), 'IPC dialog close')
  await waitFor(() => !!doc.querySelector('[aria-busy=false]'), 'idle after canceled test')
  assert.deepEqual(replies, [{ id: 'ipc-confirm-1', accepted: false }])

  // 2. Click "Remove" on saved profile -> opens shared ConfirmDialog instead of window.confirm!
  const removeBtn = doc.querySelector<HTMLButtonElement>('button[aria-label="Remove"]')
  assert(removeBtn)
  removeBtn.click()

  await waitFor(() => !!doc.querySelector('dialog.confirmDialog[open]'), 'Setup delete dialog')
  const delDialog = doc.querySelector<HTMLDialogElement>('dialog.confirmDialog[open]')!
  assert.equal(nativeConfirmCalled, false)
  assert.match(delDialog.textContent || '', /Remove saved profile and key\?/)
  const confirmDelBtn = Array.from(delDialog.querySelectorAll('button')).find(
    (b) => b.textContent?.trim() === 'Remove profile'
  )
  assert(confirmDelBtn)
  confirmDelBtn.click()

  await waitFor(
    () => !doc.querySelector('dialog.confirmDialog[open]') && !doc.body.textContent?.includes('gpt-4.1'),
    'profile deleted'
  )
  assert.equal(nativeConfirmCalled, false)
})

test('reply approval displays the exact full reply, original comment and platform identity', () => {
  const text = '**literal** ' + 'Long reply '.repeat(70)
  const prompt = formatApprovalPrompt(
    {
      purpose: 'reply',
      engine: 'codex',
      target: 'Studio',
      platform: 'douyin',
      destination: 'https://www.douyin.com/video/123',
      description: text,
      commentAuthor: 'Reader',
      summary: { source: 'First question', preview: text }
    },
    'en'
  )
  assert.equal(prompt.preview, text)
  assert(
    prompt.details?.some(
      (d) => d.label === 'Reply to' && d.value === 'Reader' && d.platform === 'douyin'
    )
  )
  assert(prompt.details?.some((d) => d.label === 'Comment' && d.value === 'First question'))
})
