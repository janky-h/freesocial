import { test } from 'node:test'
import assert from 'node:assert/strict'
import { monitor } from '../src/features/social/monitor'
import { listingReading } from '../src/features/social/posts'

const url = 'https://mp.weixin.qq.com/s/article1'
const site = {
  url,
  origin: 'https://mp.weixin.qq.com',
  channel: 'weixin-official',
  profile: '/mp/profile_ext?action=home&__biz=journal',
  handle: 'Journal',
  listingAuthor: 'Journal'
}
test('an incomplete article may request a listing read only with a verified byline', async () => {
  for (const author of ['Journal', 'Other']) {
    const page = {
      url,
      pageContextId: 'tab',
      revision: 'r1',
      dom: {
        truncated: true,
        content:
          '<div id="js_article"><div id="meta_content"><a id="js_name">' +
          author +
          '</a></div><div id="js_content"><span>777 likes</span>'
      }
    }
    await assert.rejects(
      monitor(
        {
          site,
          decide: async (_, choices) => choices[0],
          run: async (method) => {
            if (method === 'page.open' || method === 'page.observe') return page
            return {}
          }
        },
        'post'
      ),
      author === 'Journal' ? /post-metrics-unavailable/ : /denied/
    )
  }
})
test('listing fallback accepts only a single matching URL with a measured value', () => {
  const item = { url, volume: '0', topic: 'A story' }
  assert.equal(listingReading(site, [item], url)?.volume, '0')
  assert.equal(listingReading(site, [item, item], url), undefined)
  assert.equal(listingReading(site, [{ ...item, volume: '' }], url), undefined)
  assert.equal(listingReading(site, [{ ...item, url: url + '2' }], url), undefined)
})
