import { useEffect, useRef, useState } from 'react'
import type { Input } from '../../shared/api'
import { videoSizes, type FrameShape } from '../../shared/video'
import { brand, call, state, t } from './state'

export type VideoCut = Input<'video.save'>['cut']
export type Shot = VideoCut['shots'][number]
// Share the exact caption raster between the shot monitor and the local renderer.
function paint(canvas: HTMLCanvasElement, shape: FrameShape, shot: Shot) {
  const [w, h] = videoSizes[shape]
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const card = !shot.takes.length
  if (card) {
    const gradient = ctx.createLinearGradient(0, 0, w, h)
    gradient.addColorStop(0, '#0b2630')
    gradient.addColorStop(1, '#20335c')
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, w, h)
    ctx.fillStyle = '#66d8bf'
    ctx.fillRect(w * 0.44, h * 0.18, w * 0.12, 6)
  }
  const text = shot.caption.trim().replace(/\s+/g, ' ')
  if (!text) return
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  let font = card ? 56 : 38
  let lines: string[] = []
  for (; font >= 18; font -= 2) {
    ctx.font = '600 ' + font + 'px system-ui, sans-serif'
    lines = ['']
    for (const word of text.match(/[A-Za-z0-9']+\s?|./gu) ?? []) {
      const pieces = ctx.measureText(word).width > w * 0.82 ? [...word] : [word]
      for (const piece of pieces) {
        if (ctx.measureText(lines.at(-1) + piece).width > w * 0.82) lines.push('')
        lines[lines.length - 1] += piece
      }
    }
    if (lines.length * font * 1.35 < h * (card ? 0.55 : 0.32)) break
  }
  const height = font * 1.35
  const y = card ? (h - height * lines.length) / 2 : h * 0.83 - height * lines.length
  if (!card) {
    ctx.fillStyle = 'rgba(0,0,0,.74)'
    const wide = Math.max(...lines.map((l) => ctx.measureText(l).width)) + font
    ctx.beginPath()
    ctx.roundRect((w - wide) / 2, y - 8, wide, height * lines.length + 16, 12)
    ctx.fill()
  }
  ctx.fillStyle = '#fff'
  lines.forEach((line, i) => ctx.fillText(line.trim(), w / 2, y + height * (i + 0.5)))
}
export async function captionLayers(cut: VideoCut) {
  const canvas = document.createElement('canvas')
  const layers: Uint8Array<ArrayBuffer>[] = []
  for (const shot of cut.shots) {
    paint(canvas, cut.shape, shot)
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('video-render'))))
    )
    layers.push(new Uint8Array(await blob.arrayBuffer()))
  }
  return layers
}

export function Monitor({ asset, shape, shot }: { asset?: string; shape?: FrameShape; shot?: Shot }) {
  const item = state((s) => s.data?.media.find((m) => m.id === asset))
  const [source, setSource] = useState('')
  const [failed, fail] = useState(false)
  const layer = useRef<HTMLCanvasElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const [length, duration] = useState(0)
  const start = (shot?.startMs ?? 0) / 1000
  useEffect(() => {
    setSource('')
    fail(false)
    duration(0)
    if (!asset) return
    let alive = true,
      url = ''
    void call('media.read', { brand: brand(), id: asset })
      .then((bytes) => {
        if (!alive) return
        url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: item?.mime || 'video/mp4' }))
        setSource(url)
      })
      .catch(() => {
        if (alive) fail(true)
      })
    return () => {
      alive = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [asset, item?.mime])
  useEffect(() => {
    if (shot && shape && layer.current) paint(layer.current, shape, shot)
  }, [shot, shape])
  useEffect(() => {
    if (video.current && length) video.current.currentTime = start
  }, [start, length])
  const end = start + (shot?.durationMs ?? 0) / 1000
  return (
    <div className="cutMonitor">
      <div
        className="cutFrame"
        style={
          shape
            ? {
                aspectRatio: shape.replace(':', '/'),
                height: shape === '16:9' ? 'auto' : 238,
                width: shape === '16:9' ? '100%' : 'auto'
              }
            : undefined
        }
      >
        {source &&
          (item?.mime.startsWith('image/') ? (
            <img
              src={source}
              alt={item.name}
              style={{ objectFit: shot?.fit }}
              onError={() => fail(true)}
            />
          ) : (
            <video
              ref={video}
              controls
              muted={shot?.muted}
              style={{ objectFit: shot?.fit }}
              src={source}
              aria-label={item?.name || t('Video preview', '成片预览')}
              onError={() => fail(true)}
              onLoadedMetadata={(e) => {
                duration(e.currentTarget.duration)
                e.currentTarget.currentTime = start
              }}
              onPlay={(e) => {
                if (shot && (e.currentTarget.currentTime >= end || e.currentTarget.currentTime < start))
                  e.currentTarget.currentTime = start
              }}
              onTimeUpdate={(e) => {
                if (shot && !e.currentTarget.paused && e.currentTarget.currentTime >= end)
                  e.currentTarget.pause()
              }}
            />
          ))}
        {shot && <canvas ref={layer} aria-label={shot.caption} />}
      </div>
      {failed ? (
        <small role="alert">
          {t('Preview unavailable. Choose another take.', '无法预览，请选择其他片段。')}
        </small>
      ) : (
        length > 0 && (
          <small>
            {length.toFixed(1)} s{' '}
            {shot && end > length + 0.034 ? t(' · Trim exceeds clip length', ' · 裁剪超出片段长度') : ''}
          </small>
        )
      )}
    </div>
  )
}
