import { useEffect } from 'react'
import { call, get, set, state, t } from './state'
import type { BrowserStatus } from '../../shared/types'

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
  if (browser.installation === 'not-detected') return t('Not detected', '未检测到')
  if (browser.installation === 'detected') return t('Offline', '未连接')
  return t('Unavailable', '暂不可用')
}
