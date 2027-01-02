import { channelFor, channelProblem, type Channel } from './channels'

export type MediaRule = Channel['media'] | 'any'
export type PublishRules = {
  automated: boolean
  draft: boolean
  title: number
  limit: number
  media: MediaRule
  maxFiles: number
}

const IMAGES = ['image/png', 'image/jpeg']
const VIDEOS = ['video/mp4', 'video/quicktime']
export const charCount = (text: string) => Array.from(text).length

// Mirrors the runtime checks in siteFor and validatePayloadForAccount.
export function publishRules(platform: string, handle = ''): PublishRules {
  const ch = channelFor(platform)
  if (ch)
    return {
      automated: !ch.manual,
      draft: !!ch.draft && !ch.manual,
      title: ch.title,
      limit: Math.min(ch.limit, 30000),
      media: ch.media,
      maxFiles: ch.media === 'photos' ? 9 : ch.media === 'optional' ? 4 : 1
    }
  const user = handle.replace(/^@/, '').toLowerCase()
  if (platform === 'bluesky' && /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(user))
    return { automated: true, draft: false, title: 0, limit: 300, media: 'any', maxFiles: 4 }
  if (platform === 'mastodon' && /^[a-z0-9_]+@mastodon\.social$/.test(user))
    return { automated: true, draft: false, title: 0, limit: 500, media: 'any', maxFiles: 4 }
  return { automated: false, draft: false, title: 0, limit: 30000, media: 'any', maxFiles: 12 }
}

export function acceptsMedia(rules: PublishRules, mime: string) {
  if (rules.media === 'any') return /^(image|video)\//.test(mime)
  if (rules.media === 'video') return VIDEOS.includes(mime)
  if (rules.media === 'optional') return IMAGES.includes(mime) || VIDEOS.includes(mime)
  return IMAGES.includes(mime)
}

export function mediaProblem(platform: string, rules: PublishRules, mimes: string[]): MediaRule | null {
  const ch = channelFor(platform)
  if (ch) {
    const problem = channelProblem(ch, 'ok', 'ok', mimes)
    return problem === 'body' || problem === 'title' ? null : problem
  }
  return mimes.length > rules.maxFiles || mimes.some((m) => !acceptsMedia(rules, m)) ? 'any' : null
}

// Chooses the subset of shared media that one platform can publish.
export function fitMedia<T extends { id: string; mime: string }>(
  rules: PublishRules,
  files: T[],
  cover?: T
): T[] {
  const usable = files.filter((f) => acceptsMedia(rules, f.mime))
  const lead = cover && acceptsMedia(rules, cover.mime) ? [cover] : []
  const ordered = [...lead, ...usable.filter((f) => f.id !== lead[0]?.id)]
  if (rules.media === 'video' || rules.media === 'cover') return ordered.slice(0, 1)
  if (rules.media === 'optional') {
    if (ordered[0] && VIDEOS.includes(ordered[0].mime)) return ordered.slice(0, 1)
    return ordered.filter((f) => IMAGES.includes(f.mime)).slice(0, rules.maxFiles)
  }
  return ordered.slice(0, rules.maxFiles)
}
