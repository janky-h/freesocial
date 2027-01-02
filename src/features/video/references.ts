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

type Shot = Cut['shots'][number]
type Reviewed = ReferenceImage & { digest: string }

function dimensions(bytes: Buffer, mime: string) {
  try {
    const { width, height, type } = imageSize(bytes)
    const expected = type === 'jpg' ? 'image/jpeg' : 'image/' + type
    requireThat(
      expected === mime &&
        imageTypes.includes(mime) &&
        width >= 300 &&
        height >= 300 &&
        width <= 6000 &&
        height <= 6000 &&
        width / height >= 0.4 &&
        width / height <= 2.5,
      'video-image'
    )
    return { width, height }
  } catch {
    throw new Issue('video-image')
  }
}

// Only a committed shot chooses images. Never use take IDs, local paths or client URLs.
export function reviewImages(db: DatabaseSync, brand: string, shot: Shot) {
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
      ...dimensions(bytes, String(row.mime)),
      digest: createHash('sha256').update(bytes).digest('hex')
    }
    return metadata
  })
}

// Resolve again after the operator has approved. The exact bytes never enter a task record.
export function imageInputs(db: DatabaseSync, brand: string, shot: Shot, reviewed: Reviewed[]) {
  const ids = shot.references ?? []
  requireThat(ids.length === reviewed.length, 'stale')
  return reviewed.map(({ id, role, name, digest }, i) => {
    requireThat(ids[i] === id && imageRole(shot.referenceMode, i) === role, 'stale')
    const row = db.prepare('SELECT name,mime,bytes FROM assets WHERE brand=? AND id=?').get(brand, id)
    requireThat(row && row.name === name, 'stale')
    const bytes = Buffer.from(row.bytes as Uint8Array)
    const mime = String(row.mime)
    requireThat(createHash('sha256').update(bytes).digest('hex') === digest, 'stale')
    dimensions(bytes, mime)
    return {
      type: 'image_url',
      role,
      image_url: { url: 'data:' + mime + ';base64,' + bytes.toString('base64') }
    }
  })
}
