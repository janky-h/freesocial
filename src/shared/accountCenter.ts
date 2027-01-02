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
