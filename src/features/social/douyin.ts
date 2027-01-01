import { parse } from 'parse5'
import { requireThat } from '../../main/runtime/core/storage'
import { elements, text, attr } from './page'
import { metrics } from './metrics'

export const publicPlayer = (url: string) =>
  /^https:\/\/www\.douyin\.com\/jingxuan\?modal_id=(\d{1,24})$/.exec(url)?.[1]
export function playerSample(url: string, content: string) {
  const id = publicPlayer(url)
  requireThat(id, 'unsupported')
  const players = elements(parse(content)).filter((e) =>
    attr(e, 'class').split(/\s+/).includes('basePlayerContainer')
  )
  requireThat(players.length === 1, 'denied')
  const nodes = elements(players[0])
  const info = nodes.filter((e) => attr(e, 'data-e2e') === 'video-info')
  requireThat(info.length === 1 && attr(info[0], 'data-e2e-aweme-id') === id, 'denied')
  const display: Record<string, string> = {},
    counts: Record<string, number> = {}
  for (const [tag, key] of [
    ['video-player-digg', 'likes'],
    ['feed-comment-icon', 'comments'],
    ['video-player-collect', 'saves'],
    ['video-player-share', 'shares']
  ]) {
    const buttons = nodes.filter((e) => attr(e, 'data-e2e') === tag)
    if (buttons.length !== 1) continue
    const labels: Record<string, string> = {}
    const exact = metrics(buttons[0], labels)[key]
    if (exact !== undefined) counts[key] = exact
    else if (labels[key]) display[key] = labels[key]
  }
  requireThat(Object.keys(counts).length + Object.keys(display).length > 0, 'unsupported')
  return { metrics: counts, display }
}
// DSphere bounds long documents. Use the first actual topic to locate the wizard region only.
export function hotSample(html: string) {
  const root = elements(parse(html, { sourceCodeLocationInfo: true })).filter(
    (e) => attr(e, 'data-e2e') === 'search-hot-container'
  )
  if (root.length !== 1 || !root[0].sourceCodeLocation?.endTag) return
  const first = elements(root[0]).find((e) => attr(e, 'data-index') === '0')
  if (!first) return
  const topic = attr(first, 'data-text').trim()
  if (topic && topic.length <= 90 && text(first) === topic) return topic
}
