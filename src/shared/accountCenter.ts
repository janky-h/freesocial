import { platforms } from './catalog'

export function centerPreset(platform: string) {
  return platforms.find((p) => p.id === platform)?.accountCenter ?? ''
}

// Custom profile paths stay on the platform and cannot carry login parameters.
export function validCenterUrl(platform: string, value: string) {
  const p = platforms.find((p) => p.id === platform)
  if (!p || value.length > 1024) return false
  if (!value || value === p.accountCenter) return true
  if (!value.startsWith('https://') || /[?#]/.test(value)) return false
  try {
    const url = new URL(value)
    const hosts = [new URL(p.home).origin]
    if (p.accountCenter) hosts.push(new URL(p.accountCenter).origin)
    return (
      hosts.includes(url.origin) &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      !/[\s\\]/u.test(value) &&
      !/(?:^|\/)(?:login|logout|oauth|authorize|redirect|signout|callback|token)(?:\/|$)/i.test(
        decodeURIComponent(url.pathname)
      )
    )
  } catch {
    return false
  }
}

export const syncJobId = (requestId: string) => 'account-sync:' + requestId

export const syncSteps = {
  queued: { en: 'Wait for DSphere Browser', 'zh-CN': '等待 DSphere 浏览器' },
  access: { en: 'Check Work Portal access', 'zh-CN': '检查工作门户权限' },
  open: { en: 'Open Account Center in DSphere', 'zh-CN': '在 DSphere 中打开账号中心' },
  read: { en: 'Read the profile and account totals', 'zh-CN': '读取主页资料和账号统计' },
  validate: { en: 'Validate profile data', 'zh-CN': '校验账号资料' },
  stage: { en: 'Prepare a local copy for review', 'zh-CN': '暂存资料，等待核对' },
  session: { en: 'Check sign-in status', 'zh-CN': '核验登录状态' }
} as const
export type SyncStep = keyof typeof syncSteps

export const syncIntervals = [0, 15, 30, 60, 180, 360, 720, 1440] as const

export const postSyncJobId = (requestId: string) => 'posts-sync:' + requestId
export const postSyncSteps = {
  queued: syncSteps.queued,
  approve: { en: 'Prepare engine and request approval', 'zh-CN': '准备引擎并请求确认' },
  account: { en: 'Verify the selected account', 'zh-CN': '核验所选账号' },
  open: { en: 'Open published posts in DSphere', 'zh-CN': '在 DSphere 中打开已发布内容' },
  locate: { en: 'Find the published posts list', 'zh-CN': '定位已发布内容列表' },
  collect: { en: 'Read titles, links and likes', 'zh-CN': '读取标题、链接和点赞数' },
  validate: { en: 'Check links and remove duplicates', 'zh-CN': '校验链接并去重' },
  details: { en: 'Read engagement and comments', 'zh-CN': '读取互动数据和评论' },
  save: { en: 'Save daily readings locally', 'zh-CN': '按日保存到本机' }
} as const
export type PostSyncStep = keyof typeof postSyncSteps
