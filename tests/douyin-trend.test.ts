import { test } from 'node:test'
import assert from 'node:assert/strict'
import { hotSample } from '../src/features/social/douyin'
test('only a complete Douyin hotspot region in a bounded page supplies a wizard anchor', () => {
  const area =
    '<div data-e2e="search-hot-container"><div data-index="0" data-text="晨光"><span>晨光</span></div></div>'
  assert.equal(hotSample('<span>抖音热点</span>' + area + '<main>…'), '晨光')
  assert.equal(hotSample(area.slice(0, -6)), undefined)
  assert.equal(hotSample(area + area), undefined)
  assert.equal(hotSample(area.replace('search-hot-container', 'search-suggest')), undefined)
})
