export type PlatformTrendSource = {
  platform: string
  url: string
  allowedOrigins: string[]
  label: { en: string; 'zh-CN': string }
  autoEnabledByDefault: boolean
}

export const TREND_INTERVALS = [0, 30, 60, 360] as const
export type TrendIntervalMinutes = (typeof TREND_INTERVALS)[number]

// Built-in, platform-level read-only trend pages scraped directly via DSphere Browser.
// Independent of configured social accounts.
export const platformTrendSources: PlatformTrendSource[] = [
  {
    platform: 'douyin',
    url: 'https://www.douyin.com/hot',
    allowedOrigins: ['https://www.douyin.com'],
    label: { en: 'Hot Search', 'zh-CN': '抖音热榜' },
    autoEnabledByDefault: true
  },
  {
    platform: 'xiaohongshu',
    url: 'https://www.xiaohongshu.com/explore',
    allowedOrigins: ['https://www.xiaohongshu.com'],
    label: { en: 'Explore', 'zh-CN': '小红书发现' },
    autoEnabledByDefault: true
  },
  {
    platform: 'sinaweibo',
    url: 'https://s.weibo.com/top/summary',
    allowedOrigins: ['https://s.weibo.com', 'https://weibo.com'],
    label: { en: 'Hot Search', 'zh-CN': '微博热搜' },
    autoEnabledByDefault: true
  },
  {
    platform: 'zhihu',
    url: 'https://www.zhihu.com/hot',
    allowedOrigins: ['https://www.zhihu.com'],
    label: { en: 'Hot List', 'zh-CN': '知乎热榜' },
    autoEnabledByDefault: true
  },
  {
    platform: 'bilibili',
    url: 'https://www.bilibili.com/v/popular/all',
    allowedOrigins: ['https://www.bilibili.com'],
    label: { en: 'Popular', 'zh-CN': 'B站热门' },
    autoEnabledByDefault: true
  },
  {
    platform: 'kuaishou',
    url: 'https://www.kuaishou.com/brilliant',
    allowedOrigins: ['https://www.kuaishou.com'],
    label: { en: 'Trending', 'zh-CN': '快手热榜' },
    autoEnabledByDefault: false
  },
  {
    platform: 'x',
    url: 'https://x.com/explore/tabs/trending',
    allowedOrigins: ['https://x.com'],
    label: { en: 'Trending', 'zh-CN': 'X 趋势' },
    autoEnabledByDefault: false
  },
  {
    platform: 'youtube',
    url: 'https://www.youtube.com/feed/trending',
    allowedOrigins: ['https://www.youtube.com'],
    label: { en: 'Trending', 'zh-CN': 'YouTube 趋势' },
    autoEnabledByDefault: false
  },
  {
    platform: 'tiktok',
    url: 'https://www.tiktok.com/explore',
    allowedOrigins: ['https://www.tiktok.com'],
    label: { en: 'Explore', 'zh-CN': 'TikTok 热门' },
    autoEnabledByDefault: false
  },
  {
    platform: 'reddit',
    url: 'https://www.reddit.com/r/popular/',
    allowedOrigins: ['https://www.reddit.com'],
    label: { en: 'Popular', 'zh-CN': 'Reddit 热门' },
    autoEnabledByDefault: false
  },
  {
    platform: 'instagram',
    url: 'https://www.instagram.com/explore/',
    allowedOrigins: ['https://www.instagram.com'],
    label: { en: 'Explore', 'zh-CN': 'Instagram 发现' },
    autoEnabledByDefault: false
  },
  {
    platform: 'linkedin',
    url: 'https://www.linkedin.com/news/',
    allowedOrigins: ['https://www.linkedin.com'],
    label: { en: 'Top News', 'zh-CN': '领英资讯' },
    autoEnabledByDefault: false
  },
  {
    platform: 'threads',
    url: 'https://www.threads.com/search',
    allowedOrigins: ['https://www.threads.com'],
    label: { en: 'Trending', 'zh-CN': 'Threads 热门' },
    autoEnabledByDefault: false
  },
  {
    platform: 'bluesky',
    url: 'https://bsky.app/search',
    allowedOrigins: ['https://bsky.app'],
    label: { en: 'Trending', 'zh-CN': 'Bluesky 趋势' },
    autoEnabledByDefault: false
  },
  {
    platform: 'pinterest',
    url: 'https://www.pinterest.com/ideas/',
    allowedOrigins: ['https://www.pinterest.com'],
    label: { en: 'Ideas & Trends', 'zh-CN': 'Pinterest 趋势' },
    autoEnabledByDefault: false
  },
  {
    platform: 'weixin-official',
    url: 'https://mp.weixin.qq.com/',
    allowedOrigins: ['https://mp.weixin.qq.com'],
    label: { en: 'Creator Home', 'zh-CN': '公众号动态' },
    autoEnabledByDefault: false
  }
]

const byPlatform = new Map(platformTrendSources.map((source) => [source.platform, source]))

export function trendSourceFor(platform: string): PlatformTrendSource | undefined {
  return byPlatform.get(platform)
}
