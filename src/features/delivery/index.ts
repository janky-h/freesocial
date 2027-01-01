import { mkdtemp, writeFile, readFile, rename, rm } from 'node:fs/promises'
import { join, extname } from 'node:path'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { briefKey, operation } from '../../main/runtime/core/operation'
import { requireThat } from '../../main/runtime/core/storage'
import { current } from '../studio'
export const delivery = {
  'export.prepare': operation(z.strictObject(briefKey), async (c, { brand, id, revision }) => {
    const { db } = c
    const doc = current(db, brand, id, revision)
    requireThat(doc.body.trim(), 'empty')
    const folder = await c.ports.selectFolder()
    if (!folder) return null
    requireThat(c.active === brand, 'forbidden')
    current(db, brand, id, revision)
    const tmp = await mkdtemp(join(folder, '.freesocial-'))
    const name = 'FreeSocial-' + id.slice(0, 8) + '-r' + revision + '-' + randomUUID().slice(0, 8)
    async function checkedWrite(file: string, contents: Buffer | string) {
      c.signal.throwIfAborted()
      const dest = join(tmp, file)
      await writeFile(dest, contents, { flag: 'wx', mode: 0o600 })
      requireThat((await readFile(dest)).equals(Buffer.from(contents)), 'storage')
    }
    try {
      const target = doc.account
        ? db
            .prepare('SELECT platform,label,handle FROM accounts WHERE brand=? AND id=?')
            .get(brand, doc.account)
        : null
      const media: string[] = []
      for (const asset of doc.attachments) {
        const a = db.prepare('SELECT name,bytes FROM assets WHERE brand=? AND id=?').get(brand, asset)
        requireThat(a, 'forbidden')
        const file = 'media-' + (media.length + 1) + extname(String(a.name)).toLowerCase()
        await checkedWrite(file, Buffer.from(a.bytes as Uint8Array))
        media.push(file)
      }
      await checkedWrite('post.md', (doc.title ? '# ' + doc.title + '\n\n' : '') + doc.body)
      await checkedWrite(
        'manifest.json',
        JSON.stringify(
          {
            format: 1,
            id,
            revision,
            title: doc.title,
            updated: new Date(doc.updated).toISOString(),
            target,
            media,
            content: 'post.md'
          },
          null,
          2
        )
      )
      current(db, brand, id, revision)
      requireThat(c.active === brand, 'forbidden')
      c.signal.throwIfAborted()
      await rename(tmp, join(folder, name))
      return { name, revision }
    } catch (err) {
      await rm(tmp, { recursive: true, force: true })
      throw err
    }
  })
}
