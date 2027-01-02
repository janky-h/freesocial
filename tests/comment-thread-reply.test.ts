import test from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import { replyToPost, type PageTask } from '../src/features/social/browser'

const url = 'https://www.douyin.com/video/123'
const selected = { author: 'Reader', body: 'Second[赞]', remoteId: '22', sender: 'Studio' }
function fixture(mode = 'ok') {
  const row = (id: string, body: string, author = 'Reader') => `<div data-e2e="comment-item">
    <div class="comment-item-info-wrap"><span data-click-from="title">${author}</span><div data-e2e="video-comment-more"><i id="tooltip_${id}"></i></div></div>
    <div>${body}</div><div>Today</div>
    <div class="comment-item-stats-container"><span>回复</span></div></div>`
  const { document } = new JSDOM(
    `<div data-e2e="video-detail"><div data-e2e="detail-video-info" data-e2e-aweme-id="123"></div>
    <textarea></textarea><button>发送</button><div data-e2e="comment-list">
    <div>${row('11', 'First')}</div><div id="thread">${row('22', 'Second<img alt="[赞]">')}</div></div></div>`,
    { url }
  ).window
  const thread = document.querySelector('#thread')!
  const events: string[] = []
  const page = {
    dom: () => document,
    click: (el: Element) => {
      assert.equal(el.closest('#thread'), thread)
      events.push('open')
      thread.firstElementChild!.insertAdjacentHTML(
        'beforeend',
        '<div class="comment-input-inner-container"><span class="public-DraftEditorPlaceholder-inner">回复@Reader</span><div contenteditable="true" class="public-DraftEditor-content" role="combobox"></div></div>'
      )
    },
    input: (el: Element, body: string) => {
      assert.equal(el.closest('#thread'), thread)
      events.push('input')
      el.textContent = body
      if (mode === 'moved')
        thread.querySelector('.comment-item-info-wrap')!.nextElementSibling!.textContent = 'Changed'
    },
    act: (el: Element, action: string, params: { key: string }) => {
      assert.equal(action, 'press-key')
      assert.equal(params.key, 'Enter')
      assert.equal(el.closest('#thread'), thread)
      events.push('send')
      if (mode === 'ok')
        thread.insertAdjacentHTML(
          'beforeend',
          '<div class="comment-reply-list">' + row('33', 'Thanks', 'Studio') + '</div>'
        )
      else if (mode === 'wrong')
        thread.parentElement!.firstElementChild!.insertAdjacentHTML(
          'beforeend',
          '<div class="comment-reply-list">' + row('33', 'Thanks', 'Studio') + '</div>'
        )
    }
  }
  const view = {
    pageContextId: 'p',
    url,
    revision: 'r',
    targets: {
      added: [
        { id: 'general', role: 'textbox', label: '说点什么' },
        { id: 'send', role: 'button', label: '发送' }
      ]
    }
  }
  const p: PageTask = {
    site: {
      url,
      origin: 'https://www.douyin.com',
      channel: 'douyin',
      profile: '/user/self',
      handle: 'Studio'
    },
    decide: async (_, choices) => choices[0],
    run: async (method, args) => {
      if (method === 'page.script') {
        const value = await Function(
          'page',
          'input',
          'return (async()=>{' + args.source + '})()'
        )(page, args.input)
        return { value, final: view }
      }
      if (method === 'page.action') assert.fail('must not use a general comment box')
      return view
    }
  }
  return { events, run: () => replyToPost(p, 'Thanks', async () => 'one', selected) }
}
test('reply only to the selected comment, even with two comments by the same author', async () => {
  const f = fixture()
  assert.equal((await f.run()).url, url)
  assert.deepEqual(f.events, ['open', 'input', 'send'])
})
test('a changed comment blocks submission', async () => {
  const f = fixture('moved')
  await assert.rejects(f.run(), /reply-unavailable/)
  assert.deepEqual(f.events, ['open', 'input'])
})
test('a matching reply on another thread is unconfirmed and never replayed', async () => {
  const f = fixture('wrong')
  await assert.rejects(f.run(), /reply-unconfirmed/)
  assert.deepEqual(f.events, ['open', 'input', 'send'])
})
