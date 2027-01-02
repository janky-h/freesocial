import { requireThat } from '../../main/runtime/core/storage'
import { platforms } from '../../shared/catalog'

// Older clients can still supply an explicit public identifier. A display name
// alone works on every platform, including those with federated identifiers.
export function accountKey(platform: string, label: string, handle?: string) {
  const p = platforms.find((p) => p.id === platform)
  const key = (handle || label).normalize('NFKC').replace(/^@/, '').trim().toLowerCase()
  requireThat(p && key && !/\p{Cc}/u.test(key))
  if (handle) {
    requireThat(!/[\/\\]/u.test(key))
    if (p.identifier === 'federated') requireThat(/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(key))
  }
  return key
}
