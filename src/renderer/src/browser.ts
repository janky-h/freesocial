import { useEffect } from 'react'
import { call, get, set, state, t } from './state'
import { launchHeld, type BrowserStatus } from '../../shared/types'

let pending: Promise<void> | undefined
export function checkBrowser() {
  if (!pending)
    pending = call('browser.check', {})
      .then((browser) => set({ browser }))
      .catch(() => {
        set({
          browser: {
            status: 'unavailable',
            instances: [],
            installation: get().browser?.installation || 'unknown'
          }
        })
      })
      .finally(() => {
        pending = undefined
      })
  return pending
}
export function useBrowserStatus() {
  const browser = state((s) => s.browser)
  useEffect(() => {
    void checkBrowser()
    function refresh() {
      if (!document.hidden && !get().busy) void checkBrowser()
    }
    window.addEventListener('focus', refresh)
    const timer = window.setInterval(refresh, 30000)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', refresh)
    }
  }, [])
  return browser
}

export function browserLabel(browser: BrowserStatus | null) {
  if (!browser) return t('Checking…', '检测中…')
  if (browser.instances.length) return t('Online', '在线')
  if (browser.status === 'browser-incompatible')
    return t('Compatible connector required', '需要兼容的连接组件')
  if (browser.status === 'browser-running-disconnected')
    return t('Open, not connected', '已打开，未连接')
  if (browser.status === 'browser-state-unknown') return t('Status unclear', '状态待确认')
  if (browser.installation === 'not-detected') return t('Not detected', '未检测到')
  if (browser.installation === 'detected') return t('Offline', '未连接')
  return t('Unavailable', '暂不可用')
}

// Guidance for states where launching DSphere Browser cannot help.
export function browserGuidance(browser: BrowserStatus | null | undefined) {
  if (!launchHeld(browser)) return ''
  return browser!.status === 'browser-running-disconnected'
    ? t(
        'DSphere Browser is open, but FreeSocial can’t connect to it. Look in DSphere Browser for a device restriction notice and resolve it if shown. Otherwise, check that its extension is connected. FreeSocial will connect automatically.',
        'DSphere 浏览器已打开，但 FreeSocial 无法连接。请查看 DSphere 浏览器是否提示设备使用受限，如有请先处理；否则请检查其扩展是否已连接。FreeSocial 将自动连接。'
      )
    : t(
        'FreeSocial couldn’t confirm whether DSphere Browser is ready. It may still be reconnecting. Look in DSphere Browser for a device restriction notice. FreeSocial will check again automatically.',
        'FreeSocial 暂时无法确认 DSphere 浏览器是否就绪，可能仍在重新连接。请查看 DSphere 浏览器是否提示设备使用受限。FreeSocial 将自动重新检测。'
      )
}
