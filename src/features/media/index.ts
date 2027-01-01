import { randomUUID } from 'node:crypto'
import { open } from 'node:fs/promises'
import { basename, extname } from 'node:path'
import { z } from 'zod'
import { operation, scope, id } from '../../main/runtime/core/operation'
import { requireThat } from '../../main/runtime/core/storage'
const formats: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm'
}
export const media = {
  'media.create': operation(
    z.strictObject({ ...scope, kind: z.enum(['png', 'webm']), bytes: z.instanceof(Uint8Array) }),
    (c, { brand, kind, bytes }) => {
      requireThat(bytes.byteLength > 8 && bytes.byteLength <= 48 * 1024 ** 2, 'size')
      const magic = kind === 'png' ? [137, 80, 78, 71, 13, 10, 26, 10] : [26, 69, 223, 163]
      requireThat(magic.every((v, i) => bytes[i] === v))
      const asset = {
        id: randomUUID(),
        name: (kind === 'png' ? 'cover-' : 'title-') + Date.now() + '.' + kind,
        size: bytes.byteLength,
        mime: formats['.' + kind]
      }
      c.db
        .prepare('INSERT INTO assets VALUES(?,?,?,?,?)')
        .run(asset.id, brand, asset.name, asset.mime, bytes)
      c.changed()
      return asset
    }
  ),
  'media.import': operation(z.strictObject(scope), async (c, { brand }) => {
    const path = await c.ports.selectMedia()
    if (!path) return null
    const mime = formats[extname(path).toLowerCase()]
    requireThat(mime, 'unsupported')
    const file = await open(path, 'r')
    try {
      const stat = await file.stat()
      requireThat(stat.isFile() && stat.size > 0 && stat.size <= 48 * 1024 ** 2, 'size')
      const bytes = Buffer.alloc(stat.size)
      let pos = 0
      while (pos < stat.size) {
        const { bytesRead } = await file.read(bytes, pos, Math.min(1024 ** 2, stat.size - pos), pos)
        requireThat(bytesRead > 0, 'storage')
        pos += bytesRead
      }
      c.signal.throwIfAborted()
      requireThat(c.active === brand, 'forbidden')
      const asset = { id: randomUUID(), name: basename(path), size: bytes.length, mime }
      c.db.prepare('INSERT INTO assets VALUES(?,?,?,?,?)').run(asset.id, brand, asset.name, mime, bytes)
      c.changed()
      return asset
    } finally {
      await file.close()
    }
  }),
  'media.read': operation(z.strictObject({ ...scope, id }), (c, { brand, id }) => {
    const record = c.db.prepare('SELECT bytes FROM assets WHERE brand=? AND id=?').get(brand, id)
    requireThat(record, 'forbidden')
    return record.bytes as Uint8Array
  })
}
