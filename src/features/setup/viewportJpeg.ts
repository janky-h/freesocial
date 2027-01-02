import { createHash } from 'node:crypto'
import { z } from 'zod'
import { requireThat } from '../../main/runtime/core/storage'

const receipt = z.object({
  pageContextId: z.string().min(1),
  revision: z.string().min(1),
  scope: z.literal('viewport'),
  visual: z.object({
    mediaType: z.literal('image/jpeg'),
    sourceVerified: z.literal(true),
    geometryVerified: z.literal(true),
    width: z.number().int().min(1).max(1280),
    height: z.number().int().min(1).max(1280),
    sizeBytes: z.number().int().min(4).max(262144),
    sha256: z.string().length(64),
    redacted: z.boolean(),
    redactionCount: z.number().int().nonnegative()
  }),
  authentication: z.object({ status: z.string() }).optional(),
  situation: z.string().optional()
})
const jpeg = z.object({
  type: z.literal('image'),
  mimeType: z.literal('image/jpeg'),
  data: z.string().max(349528).base64()
})

// The MCP image is a sibling of the receipt, never part of its structured data.
export function viewportJpeg(raw: unknown, content: unknown, args: Record<string, unknown>) {
  const result = receipt.safeParse(raw)
  requireThat(
    result.success &&
      result.data.pageContextId === args.pageContextId &&
      result.data.revision === args.expectedRevision &&
      Array.isArray(content),
    'connection'
  )
  const { visual, authentication, situation } = result.data
  requireThat(
    !situation &&
      (!authentication || authentication.status === 'no-wall') &&
      (visual.redacted || visual.redactionCount === 0),
    'denied'
  )
  const images = content.filter((block) => block?.type === 'image')
  const image = jpeg.safeParse(images[0])
  requireThat(images.length === 1 && image.success, 'connection')
  const bytes = Buffer.from(image.data.data, 'base64')
  requireThat(
    bytes.length === visual.sizeBytes &&
      bytes.readUInt16BE(0) === 0xffd8 &&
      bytes.readUInt16BE(bytes.length - 2) === 0xffd9 &&
      createHash('sha256').update(bytes).digest('hex') === visual.sha256,
    'connection'
  )
  return image.data.data
}
