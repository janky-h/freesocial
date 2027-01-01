import { elements, text, attr, type Element } from './page'
const names = {
  reads: 'reads?|阅读量?|阅读次数',
  views: 'views?|plays?|播放量?|观看(?:次数|量)?|浏览量?',
  likes: 'likes?|favourites?|点赞(?:量|数)?|获赞|赞',
  comments: 'comments?|replies|评论(?:数|量)?|回复|留言',
  shares: 'shares?|分享(?:数|量)?',
  saves: 'saves?|bookmarks?|收藏(?:数|量)?',
  reposts: 'reposts?|boosts?|转发(?:数|量)?',
  impressions: 'impressions?|曝光量?|展现量?',
  reach: 'reach|触达',
  clicks: 'clicks?|点击量?',
  reactions: 'reactions?|心情',
  recommendations: '在看'
}
const countTags: Record<string, string> = {
  'video-player-digg': 'likes',
  'feed-comment-icon': 'comments',
  'video-player-collect': 'saves',
  'video-player-share': 'shares',
  'like-count': 'likes',
  'comment-count': 'comments',
  'share-count': 'shares',
  'collect-count': 'saves',
  'video-views': 'views',
  readNum3: 'reads',
  likeNum3: 'likes',
  old_likeNum3: 'recommendations'
}
export type Metrics = Record<string, number>
export function metrics(node: Element, display: Record<string, string> = {}) {
  const values: Metrics = {}
  const labels = elements(node).map((e) => ({
    hint: countTags[attr(e, 'data-e2e')] ?? countTags[attr(e, 'id')],
    labels: [attr(e, 'aria-label'), attr(e, 'title'), text(e)]
      .map((t) => t.trim())
      .filter((s) => s && s.length <= 90)
  }))
  for (const [key, label] of Object.entries(names)) {
    const found = new Set<number>(),
      compact = new Set<string>()
    const number = '([0-9]+(?:,[0-9]{3})*(?:\\.\\d+)?\\s*[kmb万亿千]?\\+?)'
    const pattern = new RegExp(
      '^(?:' + number + '\\s*(?:' + label + ')|(?:' + label + ')\\s*[:：]?\\s*' + number + ')$',
      'i'
    )
    const simple = new RegExp('^' + number + '$', 'i')
    for (const entry of labels)
      for (const s of entry.labels) {
        const match = s.match(pattern) ?? (entry.hint === key ? s.match(simple) : null)
        if (!match) continue
        const count = (match[1] || match[2]).trim()
        if (/^[0-9,]+$/.test(count)) {
          const n = Number(count.replaceAll(',', ''))
          if (Number.isSafeInteger(n)) found.add(n)
        } else compact.add(count)
      }
    if (found.size === 1) values[key] = [...found][0]
    else if (!found.size && compact.size === 1) display[key] = [...compact][0]
  }
  return values
}
