export type CoverPreset = {
  id: string
  width: number
  height: number
  ratio: string
  name: { en: string; 'zh-CN': string }
  use: { en: string; 'zh-CN': string }
  platforms: string[]
}

// Production cover resolution presets from dsphere-film/production/cover-presets.json
export const COVER_PRESETS: readonly CoverPreset[] = [
  {
    id: 'wechat-article-2x',
    width: 1800,
    height: 766,
    ratio: '2.35:1',
    name: { en: 'WeChat Article 2x', 'zh-CN': '公众号头图 2x' },
    use: { en: 'WeChat Official Account wide cover (2x)', 'zh-CN': '微信公众号宽幅封面（高清 2 倍）' },
    platforms: ['weixin-official']
  },
  {
    id: 'wechat-article',
    width: 900,
    height: 383,
    ratio: '2.35:1',
    name: { en: 'WeChat Article', 'zh-CN': '公众号头图' },
    use: { en: 'WeChat Official Account wide cover', 'zh-CN': '微信公众号宽幅封面' },
    platforms: ['weixin-official']
  },
  {
    id: 'portrait-3x4',
    width: 1080,
    height: 1440,
    ratio: '3:4',
    name: { en: 'Portrait 3:4', 'zh-CN': '竖版 3:4' },
    use: { en: 'Xiaohongshu / Rednote / Instagram feed', 'zh-CN': '小红书 / Instagram 竖版图文封面' },
    platforms: ['xiaohongshu', 'instagram']
  },
  {
    id: 'vertical-fhd',
    width: 1080,
    height: 1920,
    ratio: '9:16',
    name: { en: 'Vertical FHD 9:16', 'zh-CN': '竖屏 9:16 (1080p)' },
    use: {
      en: 'Douyin / TikTok / WeChat Channels / Reels',
      'zh-CN': '抖音 / TikTok / 视频号 / Reels 竖屏封面'
    },
    platforms: ['douyin', 'tiktok', 'kuaishou', 'wechat', 'instagram', 'youtube']
  },
  {
    id: 'vertical-4k',
    width: 2160,
    height: 3840,
    ratio: '9:16',
    name: { en: 'Vertical 4K 9:16', 'zh-CN': '竖屏 4K 9:16' },
    use: { en: 'YouTube Shorts / 4K vertical artwork', 'zh-CN': 'YouTube Shorts / 4K 竖屏封面' },
    platforms: ['youtube', 'tiktok', 'douyin']
  },
  {
    id: 'landscape-4k',
    width: 3840,
    height: 2160,
    ratio: '16:9',
    name: { en: 'Landscape 4K 16:9', 'zh-CN': '横屏 4K 16:9' },
    use: { en: 'YouTube video thumbnail / 4K landscape', 'zh-CN': 'YouTube 视频封面 / 4K 横屏' },
    platforms: ['youtube', 'bilibili']
  },
  {
    id: 'landscape-fhd',
    width: 1920,
    height: 1080,
    ratio: '16:9',
    name: { en: 'Landscape FHD 16:9', 'zh-CN': '横屏 16:9 (1080p)' },
    use: {
      en: 'YouTube / Bilibili / LinkedIn / Douyin landscape',
      'zh-CN': 'YouTube / B站 / 领英 / 抖音横屏封面'
    },
    platforms: ['youtube', 'bilibili', 'linkedin', 'douyin', 'zhihu', 'x']
  },
  {
    id: 'landscape-hd',
    width: 1280,
    height: 720,
    ratio: '16:9',
    name: { en: 'Landscape HD 16:9', 'zh-CN': '横屏 16:9 (720p)' },
    use: { en: 'Compact landscape thumbnail', 'zh-CN': '轻量横屏视频封面' },
    platforms: ['youtube', 'bilibili', 'zhihu']
  },
  {
    id: 'portrait-4x5',
    width: 1080,
    height: 1350,
    ratio: '4:5',
    name: { en: 'Portrait 4:5', 'zh-CN': '竖版 4:5' },
    use: { en: 'Instagram / Facebook / LinkedIn portrait', 'zh-CN': 'Instagram / Facebook / 领英竖版' },
    platforms: ['instagram', 'facebook', 'linkedin']
  },
  {
    id: 'square-1080',
    width: 1080,
    height: 1080,
    ratio: '1:1',
    name: { en: 'Square 1080', 'zh-CN': '方图 1:1 (1080)' },
    use: { en: 'WeChat square tile / Instagram square', 'zh-CN': '微信次条方图 / 通用方形封面' },
    platforms: ['wechat', 'weixin-official', 'instagram', 'xiaohongshu', 'sinaweibo']
  },
  {
    id: 'square-1200',
    width: 1200,
    height: 1200,
    ratio: '1:1',
    name: { en: 'Square 1200', 'zh-CN': '方图 1:1 (1200)' },
    use: { en: 'LinkedIn / Facebook / X square post', 'zh-CN': '领英 / Facebook / X 方形配图' },
    platforms: ['linkedin', 'facebook', 'x', 'sinaweibo']
  },
  {
    id: 'landscape-16x10',
    width: 1280,
    height: 800,
    ratio: '16:10',
    name: { en: 'Bilibili 16:10', 'zh-CN': 'B站 16:10' },
    use: { en: 'Bilibili / wide-surface compatibility', 'zh-CN': 'B站及宽幅封面兼容规格' },
    platforms: ['bilibili']
  },
  {
    id: 'landscape-4x3',
    width: 1200,
    height: 900,
    ratio: '4:3',
    name: { en: 'Bilibili 4:3', 'zh-CN': 'B站 4:3' },
    use: { en: 'Bilibili 4:3 cover variant', 'zh-CN': 'B站 4:3 传统封面规格' },
    platforms: ['bilibili', 'zhihu']
  },
  {
    id: 'link-1200x628',
    width: 1200,
    height: 628,
    ratio: '1.91:1',
    name: { en: 'Social Wide 1200×628', 'zh-CN': '宽幅卡片 1200×628' },
    use: { en: 'X / LinkedIn / wide link post', 'zh-CN': 'X / 领英 / 宽幅社交卡片' },
    platforms: ['x', 'linkedin', 'facebook', 'zhihu']
  },
  {
    id: 'link-1200x630',
    width: 1200,
    height: 630,
    ratio: '1.9:1',
    name: { en: 'Open Graph 1200×630', 'zh-CN': '链接预览 1200×630' },
    use: { en: 'Facebook / Open Graph link preview', 'zh-CN': 'Facebook / Open Graph 分享封面' },
    platforms: ['facebook', 'linkedin', 'x', 'threads']
  },
  {
    id: 'pinterest-2x3',
    width: 1000,
    height: 1500,
    ratio: '2:3',
    name: { en: 'Pinterest 2:3', 'zh-CN': 'Pinterest 2:3' },
    use: { en: 'Pinterest standard image Pin', 'zh-CN': 'Pinterest 标准竖图封面' },
    platforms: ['pinterest']
  },
  {
    id: 'instagram-landscape',
    width: 1080,
    height: 566,
    ratio: '1.91:1',
    name: { en: 'Instagram Landscape', 'zh-CN': 'Instagram 横图' },
    use: { en: 'Instagram landscape post', 'zh-CN': 'Instagram 横版帖子封面' },
    platforms: ['instagram']
  },
  {
    id: 'reels-compact',
    width: 420,
    height: 654,
    ratio: '0.64:1',
    name: { en: 'Reels Compact', 'zh-CN': 'Reels 紧凑封面' },
    use: { en: 'Compact Reel cover compatibility variant', 'zh-CN': 'Reels 紧凑比例兼容封面' },
    platforms: ['instagram', 'tiktok']
  }
] as const

const PRESET_MAP = new Map(COVER_PRESETS.map((p) => [p.id, p]))

export const PLATFORM_COVER_PRIORITY: Record<string, readonly string[]> = {
  'weixin-official': ['wechat-article-2x', 'wechat-article', 'square-1080'],
  xiaohongshu: ['portrait-3x4', 'square-1080', 'vertical-fhd'],
  douyin: ['vertical-fhd', 'landscape-fhd', 'portrait-3x4'],
  tiktok: ['vertical-fhd', 'vertical-4k', 'reels-compact'],
  kuaishou: ['vertical-fhd', 'portrait-3x4', 'landscape-fhd'],
  wechat: ['vertical-fhd', 'square-1080', 'landscape-fhd'],
  youtube: ['landscape-4k', 'landscape-fhd', 'landscape-hd', 'vertical-4k'],
  bilibili: ['landscape-fhd', 'landscape-16x10', 'landscape-4x3', 'landscape-4k'],
  instagram: ['portrait-4x5', 'portrait-3x4', 'square-1080', 'vertical-fhd', 'instagram-landscape'],
  linkedin: ['landscape-fhd', 'link-1200x628', 'square-1200', 'portrait-4x5'],
  x: ['link-1200x628', 'landscape-fhd', 'square-1200'],
  facebook: ['link-1200x630', 'square-1200', 'portrait-4x5'],
  pinterest: ['pinterest-2x3', 'portrait-3x4'],
  zhihu: ['landscape-fhd', 'link-1200x628', 'landscape-4x3'],
  sinaweibo: ['square-1200', 'landscape-fhd', 'portrait-3x4'],
  threads: ['portrait-4x5', 'link-1200x630', 'square-1080']
}

export function coverPresetFor(id: string): CoverPreset | undefined {
  return PRESET_MAP.get(id)
}

export function platformCoverPresets(platform: string): CoverPreset[] {
  const ids = PLATFORM_COVER_PRIORITY[platform] ?? ['landscape-fhd', 'portrait-3x4', 'square-1080']
  return ids.map((id) => PRESET_MAP.get(id)).filter((p): p is CoverPreset => !!p)
}

export function primaryCoverPreset(platform: string): CoverPreset {
  return platformCoverPresets(platform)[0] ?? COVER_PRESETS[6]
}

export function coverRatioMatches(
  actualW: number,
  actualH: number,
  targetW: number,
  targetH: number,
  tolerance = 0.08
) {
  if (actualW <= 0 || actualH <= 0 || targetW <= 0 || targetH <= 0) return false
  const actual = actualW / actualH
  const target = targetW / targetH
  return Math.abs(actual - target) / target <= tolerance
}

export function inferCoverPreset(width: number, height: number): CoverPreset {
  if (width <= 0 || height <= 0) return COVER_PRESETS[6]
  const exact = COVER_PRESETS.find((p) => p.width === width && p.height === height)
  if (exact) return exact
  const ratio = width / height
  let best = COVER_PRESETS[6]
  let bestScore = Number.POSITIVE_INFINITY
  for (const p of COVER_PRESETS) {
    const pRatio = p.width / p.height
    const ratioDiff = Math.abs(ratio - pRatio) / pRatio
    const sizeDiff = (Math.abs(width - p.width) / Math.max(width, p.width)) * 0.05
    const score = ratioDiff + sizeDiff
    if (score < bestScore) {
      bestScore = score
      best = p
    }
  }
  return best
}

export function bestCoverForPlatform<
  T extends { id: string; presetId: string; width: number; height: number }
>(platform: string, covers: T[]): T | null {
  if (!covers.length) return null
  const preferred = platformCoverPresets(platform)
  // 1. Exact preset match in platform priority order
  for (const preset of preferred) {
    const hit = covers.find((c) => c.presetId === preset.id)
    if (hit) return hit
  }
  // 2. Aspect-ratio match against primary preferred preset
  const primary = preferred[0]
  if (primary) {
    const targetRatio = primary.width / primary.height
    let best: T | null = null
    let bestDiff = Number.POSITIVE_INFINITY
    for (const c of covers) {
      const w = c.width || coverPresetFor(c.presetId)?.width || 0
      const h = c.height || coverPresetFor(c.presetId)?.height || 0
      if (!w || !h) continue
      const diff = Math.abs(w / h - targetRatio) / targetRatio
      if (diff < bestDiff) {
        bestDiff = diff
        best = c
      }
    }
    if (best) return best
  }
  return covers[0]
}

// Pure zero-dependency image dimension parser (PNG, JPEG, WebP, GIF, SVG)
export function parseImageDimensions(bytes: Uint8Array, mime = ''): { width: number; height: number } {
  if (bytes.byteLength < 10) return { width: 0, height: 0 }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

  // PNG: 89 50 4E 47 0D 0A 1A 0A, IHDR width@16, height@20 (big-endian)
  if (
    bytes.byteLength >= 24 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return { width: view.getUint32(16, false), height: view.getUint32(20, false) }
  }

  // GIF: "GIF87a" / "GIF89a", width@6, height@8 (little-endian)
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) {
    return { width: view.getUint16(6, true), height: view.getUint16(8, true) }
  }

  // WebP: "RIFF"...."WEBP"
  if (
    bytes.byteLength >= 30 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    const chunk = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15])
    if (chunk === 'VP8X' && bytes.byteLength >= 30) {
      const w = 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16))
      const h = 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16))
      return { width: w, height: h }
    }
    if (chunk === 'VP8 ' && bytes.byteLength >= 30) {
      return { width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff }
    }
    if (chunk === 'VP8L' && bytes.byteLength >= 25) {
      const bits = view.getUint32(21, true)
      return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 }
    }
  }

  // JPEG: FF D8 ... SOF0..SOF15 markers
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    let offset = 2
    while (offset + 8 < bytes.byteLength) {
      if (bytes[offset] !== 0xff) {
        offset++
        continue
      }
      while (offset < bytes.byteLength && bytes[offset] === 0xff) offset++
      if (offset >= bytes.byteLength) break
      const marker = bytes[offset++]
      if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        continue
      }
      if (offset + 2 > bytes.byteLength) break
      const segLen = view.getUint16(offset, false)
      if (segLen < 2 || offset + segLen > bytes.byteLength) break
      if (
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf)
      ) {
        if (offset + 7 <= bytes.byteLength) {
          return {
            height: view.getUint16(offset + 3, false),
            width: view.getUint16(offset + 5, false)
          }
        }
      }
      offset += segLen
    }
  }

  // SVG: parse viewBox or width/height attributes from first 2 KB
  if (mime === 'image/svg+xml' || bytes[0] === 0x3c) {
    const head = new TextDecoder().decode(bytes.subarray(0, Math.min(bytes.byteLength, 2048)))
    const vb = head.match(/viewBox\s*=\s*["']\s*[\d.-]+\s+[\d.-]+\s+([\d.]+)\s+([\d.]+)\s*["']/i)
    if (vb) {
      return { width: Math.round(Number(vb[1])), height: Math.round(Number(vb[2])) }
    }
    const wMatch = head.match(/\bwidth\s*=\s*["']\s*([\d.]+)(?:px)?\s*["']/i)
    const hMatch = head.match(/\bheight\s*=\s*["']\s*([\d.]+)(?:px)?\s*["']/i)
    if (wMatch && hMatch) {
      return { width: Math.round(Number(wMatch[1])), height: Math.round(Number(hMatch[1])) }
    }
  }

  return { width: 0, height: 0 }
}
