import sites from '../../docs/FS-001/platforms.json'
import agents from '../../docs/FS-001/local-agents.json'
import models from '../../docs/FS-001/providers.json'
export const platforms = sites.platforms
export const providers = models.providers
export const tools = agents.agents
export type Mark = { color: string; paths?: string[]; monogram?: string }
export const toolMarks: Record<string, Mark> = agents.logos
export const modelMarks: Record<string, Mark> = {
  ...models.logos,
  seedream: { color: '#7652bd', monogram: 'Sr' },
  seedance: { color: '#2465ce', monogram: 'Sd' }
}
export const download = 'https://work.dsphereai.com/download/index.html'

// Search aliases include generic categories. Only unique display names and domains
// can identify the platform of a Work record.
export function workPlatform(name: string) {
  const key = name.trim().toLowerCase()
  const aliases = new Map([
    ['twitter', 'x'],
    ['x (twitter)', 'x'],
    ['rednote', 'xiaohongshu'],
    ['wechat official accounts', 'weixin-official'],
    ['wechat official account', 'weixin-official'],
    ['weixin official account', 'weixin-official'],
    ['微信公众平台', 'weixin-official']
  ])
  const platform = aliases.get(key)
  if (platform) return platforms.find((p) => p.id === platform)
  const matches = platforms.filter((p) =>
    [p.name.en, p.name['zh-CN'], new URL(p.home).hostname.replace(/^www\./, '')].some(
      (v) => v.toLowerCase() === key
    )
  )
  return matches.length === 1 ? matches[0] : undefined
}
