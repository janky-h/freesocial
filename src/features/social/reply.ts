import type { ReportReply } from '../../shared/replyProgress'
import { setTimeout as delay } from 'node:timers/promises'
import { z } from 'zod'
import { Issue, requireThat } from '../../main/runtime/core/storage'
import { commentTextProgram } from './douyinPosts'
import { task, type PageTask } from './page'
import { PAGE_FRESHNESS_TTL_MS, isPageFresh, reloadReusedPage } from './pageReuse'

type Thread = { author: string; body: string; remoteId: string; sender: string }

// Only DSphere can resolve inert DOM nodes to controls. Re-identify the row
// from a fresh copy on every step. Never select a page-wide composer.
const threadLookup = `
const doc = await page.dom()
${commentTextProgram}
const one = nodes => nodes.length === 1 ? nodes[0] : null
const visible = e => !e.closest('[hidden],[aria-hidden="true"],[inert]')
const all = (root,selector) => [...root.querySelectorAll(selector)].filter(visible)
const dy = input.video !== ''
const root = dy ? one(all(doc,'[data-e2e="video-detail"]')) : doc
if(!root) return 'missing'
if(dy && one(all(root,'[data-e2e="detail-video-info"]'))?.getAttribute('data-e2e-aweme-id') !== input.video) return 'missing'
const selector = dy ? '[data-e2e="comment-item"],[data-e2e="comment-reply-item"]' : '[data-comment-id],[data-e2e="comment-item"],.comment-item'
const owned = (row,query) => all(row,query).filter(e=>e.closest(selector)===row)
const identity = row => {
  const header = one(owned(row,'.comment-item-info-wrap'))
  const name = header?.querySelector('[data-click-from="title"]') || one(owned(row,'[data-comment-author],.comment-author'))
  const message = header?.nextElementSibling || one(owned(row,'[data-comment-body],.comment-text'))
  const id = row.getAttribute('data-comment-id') || header?.querySelector('[data-e2e="video-comment-more"] [id^="tooltip_"]')?.id.slice(8)
  return {author:name?.textContent.trim(),body:message && messageText(message).trim(),id}
}
const rows = all(root,selector)
const row = one(rows.filter(el=>{
  const x=identity(el)
  return x.author===input.author && x.body===input.body && (!input.remoteId || x.id===input.remoteId)
}))
if(!row) return 'missing'
const container = dy && row.parentElement?.parentElement?.matches('[data-e2e="comment-list"]') && row===row.parentElement.firstElementChild ? row.parentElement : row
const replies = all(container,selector).filter(el=>el!==row && (row.contains(el) ||
  el.matches('[data-e2e="comment-reply-item"]') ||
  el.closest('[data-e2e="comment-reply-list"],.comment-reply-list') ||
  (input.remoteId && el.getAttribute('data-parent-id')===input.remoteId)))
const exists = replies.some(el=>{
  const x=identity(el)
  return x.body===input.text && x.author===input.sender
})
`
const verification = threadLookup + "return exists ? 'verified':'waiting'"
const program = `${threadLookup}
if(input.stage==='verify')return exists ? 'verified':'waiting'
if(exists) return 'duplicate'
if(input.stage==='open'){
  const link=one(owned(row,dy ? '.comment-item-stats-container span' : 'button,[role="button"],[data-action="reply"]').filter(el=>/^(回复|reply)$/i.test(el.textContent.trim())))
  if(!link)return 'missing'
  await page.click(link)
  return 'opened'
}
const editor=one(owned(row,dy ? '.comment-input-inner-container .public-DraftEditor-content[contenteditable="true"]' : 'textarea,[contenteditable="true"]'))
if(!editor || editor.disabled || editor.getAttribute('aria-disabled')==='true')return 'missing'
const value=editor.tagName==='TEXTAREA' ? editor.value : editor.textContent
if(input.stage==='input'){
  if(value.trim())return 'occupied'
  if(dy && one(owned(row,'.public-DraftEditorPlaceholder-inner'))?.textContent.trim()!=='回复@'+input.author)return 'missing'
  await page.input(editor,input.text)
  return 'typed'
}
if(input.stage!=='send' || value.trim()!==input.text || editor.getAttribute('aria-expanded')==='true')return 'missing'
if(dy)await page.act(editor,'press-key',{key:'Enter'})
else {
  const send=one(owned(row,'button,[role="button"]').filter(el=>/^(send|发送|提交回复)$/i.test(el.textContent.trim()) && !el.disabled && el.getAttribute('aria-disabled')!=='true'))
  if(!send)return 'missing'
  await page.click(send)
}
return 'submitted'`

const response = z.object({
  value: z.string(),
  final: z.object({ url: z.string(), revision: z.string().min(1) }),
  outcomeUnknown: z.literal(false).optional()
})

export async function replyToPost(
  p: PageTask,
  text: string,
  commit: () => Promise<string>,
  thread: Thread,
  report?: ReportReply,
  verifyOnly = false
) {
  const { site, decide, run, signal } = p
  requireThat(!site.readOnly, 'unsupported')
  const video =
    site.channel === 'douyin' ? /^https:\/\/www\.douyin\.com\/video\/(\d+)$/.exec(site.url)?.[1] : ''
  requireThat(video !== undefined, 'reply-unavailable')
  let submitted = false
  try {
    return await task(p, verifyOnly ? 'post' : 'reply', async (pageContextId, read) => {
      const step = async (stage: 'open' | 'input' | 'send' | 'verify', key?: string) => {
        signal?.throwIfAborted()
        const v = await read()
        requireThat(
          v.url === site.url &&
            (!site.accountId
              ? !v.accountId && v.accountSite !== 'other'
              : v.accountId === site.accountId && v.accountSite === 'own'),
          'denied'
        )
        const input = { ...thread, text, video, stage }
        requireThat(Buffer.byteLength(JSON.stringify(input)) <= 8192, 'size')
        if (stage === 'send') {
          signal?.throwIfAborted()
          report?.('send')
          submitted = true
        }
        const result = response.safeParse(
          await run(
            'page.script',
            {
              pageContextId,
              source: verifyOnly ? verification : program,
              input,
              description: 'Approved comment reply in the selected thread · ' + stage
            },
            key
          )
        )
        requireThat(result.success && result.data.final.url === site.url, 'reply-unavailable')
        return result.data
      }
      if (verifyOnly) {
        report?.('verify')
        const result = await step('verify')
        requireThat(result.value === 'verified', 'reply-unconfirmed')
        return result.final
      }
      report?.('thread')
      const evidence = { url: site.url, account: site.handle }
      await decide('Open Reply on the verified comment only', ['compose'], evidence)
      let opened = await step('open')
      // 'missing' is returned only before any click. Never repeat an effect.
      // If a stale reused tab doesn't contain a newly arrived comment yet, reload once in-place.
      if (
        opened.value === 'missing' &&
        !isPageFresh(pageContextId, site.url, PAGE_FRESHNESS_TTL_MS.post)
      ) {
        const reloaded = await reloadReusedPage(
          run,
          pageContextId,
          'Refresh stale post page to locate the selected comment thread',
          site.url,
          true
        )
        if (reloaded) opened = await step('open')
      }
      for (const ms of [1200, 3000]) {
        if (opened.value !== 'missing') break
        await delay(ms, undefined, { signal })
        opened = await step('open')
      }
      requireThat(opened.value === 'opened', 'reply-unavailable')
      report?.('compose')
      requireThat((await step('input')).value === 'typed', 'reply-unavailable')
      await decide('Send the approved text once in the selected comment thread', ['submit'], evidence)
      const sent = await step('send', await commit())
      if (sent.value === 'missing' || sent.value === 'duplicate') submitted = false
      requireThat(sent.value === 'submitted', 'reply-unavailable')
      report?.('verify')
      await run('page.wait', { pageContextId, until: 'settled', timeoutMs: 5000 })
      let after = await step('verify')
      if (after.value === 'waiting') {
        await delay(1200, undefined, { signal })
        after = await step('verify')
      }
      requireThat(after.value === 'verified', 'reply-unconfirmed')
      return after.final
    })
  } catch (error) {
    if (submitted) throw new Issue('reply-unconfirmed')
    throw error
  }
}
