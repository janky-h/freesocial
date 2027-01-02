import { useEffect, useState } from 'react'
import { brand, call, state, t } from './state'

export function AssetThumbnail({ id, onReady }: { id: string; onReady?: (id: string) => void }) {
  const asset = state((s) => s.data?.media.find((m) => m.id === id))
  const [src, setSrc] = useState('')
  const [failed, fail] = useState(false)
  useEffect(() => {
    let current = true,
      url = ''
    setSrc('')
    fail(false)
    if (!asset?.mime.startsWith('image/')) return
    void call('media.read', { brand: brand(), id })
      .then((bytes) => {
        if (!current) return
        url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: asset.mime }))
        setSrc(url)
      })
      .catch(() => {
        if (current) fail(true)
      })
    return () => {
      current = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [id, asset?.mime])
  if (!asset || failed) return <small role="alert">{t('Image unavailable', '图片不可用')}</small>
  return src ? (
    <img
      className="assetThumbnail"
      src={src}
      alt={asset.name}
      onLoad={() => onReady?.(id)}
      onError={() => fail(true)}
    />
  ) : (
    <small>{t('Loading…', '加载中…')}</small>
  )
}
