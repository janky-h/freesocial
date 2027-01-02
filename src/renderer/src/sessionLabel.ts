import type { SessionStatus } from '../../shared/types'
import { t } from './state'

export function sessionLabel(status: SessionStatus | undefined) {
  switch (status) {
    case 'signed-in':
      return t('Signed in', '已登录')
    case 'browser-signed-in':
      return t('Browser signed in', '浏览器已登录')
    case 'mismatch':
      return t('Different account', '其他账号已登录')
    case 'signed-out':
      return t('Sign-in needed', '需登录')
    case 'offline':
      return t('Browser offline', '浏览器离线')
    default:
      return t('Unchecked', '未核验')
  }
}
