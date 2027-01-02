import { createHash } from 'node:crypto'
import { requireThat, Issue } from '../../main/runtime/core/storage'
import type { Context } from '../../main/runtime/core/operation'
import type { Link } from './index'
export const sum = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex')
export function link(c: Context, brand: string, id: string): Link {
  requireThat(c.active === brand, 'forbidden')
  const workRecord = c.db
    .prepare(
      'SELECT a.platform,a.handle,a.label,w.instance,w.accountId,w.appId,w.baseName,w.token,w.pending FROM accounts a JOIN work_links w ON a.id=w.id AND a.brand=w.brand WHERE a.brand=? AND a.id=?'
    )
    .get(brand, id) as Link | undefined
  if (workRecord) {
    requireThat(!workRecord.pending && workRecord.token && workRecord.baseName, 'denied')
    return { ...workRecord, bindingKind: 'work' }
  }
  const localRecord = c.db
    .prepare(
      'SELECT a.platform,a.handle,a.label,b.instance FROM accounts a JOIN browser_bindings b ON a.id=b.id AND a.brand=b.brand WHERE a.brand=? AND a.id=?'
    )
    .get(brand, id) as { platform: string; handle: string; label: string; instance: string } | undefined
  requireThat(localRecord, 'denied')
  return {
    platform: localRecord.platform,
    handle: localRecord.handle,
    label: localRecord.label,
    instance: localRecord.instance,
    accountId: '',
    appId: '',
    baseName: null,
    token: null,
    pending: null,
    bindingKind: 'local'
  }
}

export function activeBinding(c: Context, brand: string, id: string) {
  try {
    return sum(link(c, brand, id))
  } catch (error) {
    if (error instanceof Issue && error.code === 'denied') return null
    throw error
  }
}
