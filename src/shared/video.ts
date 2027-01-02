export const videoSizes = {
  '9:16': [720, 1280],
  '16:9': [1280, 720],
  '1:1': [720, 720]
} as const
export type FrameShape = keyof typeof videoSizes
export const cutLength = (shots: { durationMs: number }[]) =>
  shots.reduce((sum, shot) => sum + shot.durationMs, 0)

export function subtitles(shots: { durationMs: number; caption: string }[]) {
  const stamp = (ms: number) => new Date(ms).toISOString().slice(11, 23).replace('.', ',')
  let time = 0,
    cue = 0
  return shots
    .map((shot) => {
      const start = time
      time += shot.durationMs
      return shot.caption.trim()
        ? `${++cue}\n${stamp(start)} --> ${stamp(time)}\n${shot.caption.trim().replace(/\s*\n\s*/g, ' ')}\n\n`
        : ''
    })
    .join('')
}

export const seedanceRegions = {
  beijing: {
    host: 'ark.cn-beijing.volces.com',
    imageModel: 'doubao-seedream-4-5-251128',
    model: 'doubao-seedance-2-0-260128',
    portal: 'https://console.volcengine.com/ark/region:ark+cn-beijing/apiKey',
    storage: 'tos-cn-beijing.volces.com'
  },
  singapore: {
    host: 'ark.ap-southeast.bytepluses.com',
    imageModel: 'seedream-4-5-251128',
    model: 'dreamina-seedance-2-0-260128',
    portal: 'https://console.byteplus.com/ark/region:ark+ap-southeast-1/apikey',
    storage: 'tos-ap-southeast-1.volces.com'
  }
} as const
export type VideoRegion = keyof typeof seedanceRegions

export const referenceSizes = {
  '9:16': '1600x2848',
  '16:9': '2848x1600',
  '1:1': '2048x2048'
} as const satisfies Record<FrameShape, string>
export const maxCharacterReferences = 14
export const maxReferences = 9
export const maxImageBytes = 30_000_000
export const maxRequestBytes = 64_000_000
export const imageTypes = ['image/png', 'image/jpeg', 'image/webp']
export type ReferenceMode = 'reference' | 'frames'
export function imageRole(mode: ReferenceMode | undefined, order: number) {
  return mode === 'frames' ? (order === 0 ? 'first_frame' : 'last_frame') : 'reference_image'
}
export type ImageRole = ReturnType<typeof imageRole>
export type ReferenceImage = {
  id: string
  name: string
  role: ImageRole
  size: number
  width: number
  height: number
}
export function referenceLabel(role: ImageRole, index: number, zh: boolean) {
  switch (role) {
    case 'first_frame':
      return zh ? '首帧' : 'First frame'
    case 'last_frame':
      return zh ? '尾帧' : 'Last frame'
    case 'reference_image':
      return zh ? '参考图 ' + (index + 1) : 'Image ' + (index + 1)
  }
}

export function batchIssue(shot: { direction: string; imagePrompt?: string; durationMs: number }) {
  if (!shot.direction.trim() || /(?:^|\s)--[a-z]/i.test(shot.direction)) return 'direction'
  if (!(shot.imagePrompt ?? shot.direction).trim()) return 'prompt'
  if (shot.durationMs > 15000) return 'duration'
  return null
}
