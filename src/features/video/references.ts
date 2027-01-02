import { createHash } from 'node:crypto'
import { imageSize } from 'image-size'
import type { DatabaseSync } from 'node:sqlite'
import { Issue, requireThat } from '../../main/runtime/core/storage'
import {
  imageRole,
  imageTypes,
  maxImageBytes,
  maxRequestBytes,
  type ReferenceImage
} from '../../shared/video'
import type { Cut } from './storyboard'

type Source = Pick<Cut['shots'][number], 'references' | 'referenceMode'>
type Purpose = 'video' | 'character'
type Reviewed = ReferenceImage & { digest: string }

function dimensions(bytes: Buffer, mime: string, purpose: Purpose) {
  const issue = purpose === 'character' ? 'character-image' : 'video-image'
  try {
    const { width, height, type } = imageSize(bytes)
    const expected = type === 'jpg' ? 'image/jpeg' : 'image/' + type
    const ratio = width / height
    const valid =
      purpose === 'character'
        ? width > 14 && height > 14 && width * height <= 36_000_000 && ratio >= 1 / 16 && ratio <= 16
        : width >= 300 &&
          height >= 300 &&
          width <= 6000 &&
          height <= 6000 &&
          ratio >= 0.4 &&
          ratio <= 2.5
    requireThat(expected === mime && imageTypes.includes(mime) && valid, issue)
    return { width, height }
  } catch {
    throw new Issue(issue)
  }
}

// Only the saved cut chooses images. Never use take IDs, local paths or client URLs.
export function reviewImages(db: DatabaseSync, brand: string, shot: Source, purpose: Purpose = 'video') {
  const images = shot.references ?? []
  if (!images.length) return []
  const info = db.prepare('SELECT name,mime,length(bytes) size FROM assets WHERE brand=? AND id=?')
  const read = db.prepare('SELECT bytes FROM assets WHERE brand=? AND id=?')
  let encoded = 0
  return images.map((id, index) => {
    const row = info.get(brand, id)
    requireThat(row, 'forbidden')
    const size = Number(row.size)
    encoded += 4 * Math.ceil(size / 3)
    requireThat(size < maxImageBytes && encoded < maxRequestBytes, 'video-image-size')
    const bytes = Buffer.from(read.get(brand, id)!.bytes as Uint8Array)
    const metadata: Reviewed = {
      id,
      name: String(row.name),
      role: imageRole(shot.referenceMode, index),
      size,
      ...dimensions(bytes, String(row.mime), purpose),
      digest: createHash('sha256').update(bytes).digest('hex')
    }
    return metadata
  })
}

// Resolve again after the operator has approved. The exact bytes never enter a task record.
export function imageInputs(
  db: DatabaseSync,
  brand: string,
  shot: Source,
  reviewed: Reviewed[],
  purpose: Purpose = 'video'
) {
  const ids = shot.references ?? []
  requireThat(ids.length === reviewed.length, 'stale')
  return reviewed.map(({ id, role, name, digest }, i) => {
    requireThat(ids[i] === id && imageRole(shot.referenceMode, i) === role, 'stale')
    const row = db.prepare('SELECT name,mime,bytes FROM assets WHERE brand=? AND id=?').get(brand, id)
    requireThat(row && row.name === name, 'stale')
    const bytes = Buffer.from(row.bytes as Uint8Array)
    const mime = String(row.mime)
    requireThat(createHash('sha256').update(bytes).digest('hex') === digest, 'stale')
    dimensions(bytes, mime, purpose)
    return {
      type: 'image_url',
      role,
      image_url: { url: 'data:' + mime + ';base64,' + bytes.toString('base64') }
    }
  })
}
