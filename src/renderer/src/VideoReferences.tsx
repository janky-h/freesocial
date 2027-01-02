import { ArrowLeft, ArrowRight, X } from 'lucide-react'
import {
  imageRole,
  imageTypes,
  maxReferences,
  maxImageBytes,
  referenceLabel,
  type ReferenceMode
} from '../../shared/video'
import { state, t } from './state'
import { MediaMultiCombobox } from './Combobox'
import { AssetThumbnail } from './AssetThumbnail'
import type { Shot } from './VideoPreview'

export function VideoReferences({
  shot,
  update
}: {
  shot: Shot
  update: (patch: Partial<Shot>) => void
}) {
  const { data } = state()
  const images = data!.media.filter((a) => imageTypes.includes(a.mime))
  const ids = shot.references ?? []
  const mode = shot.referenceMode ?? 'reference'
  const max = mode === 'frames' ? 2 : maxReferences
  const label = t('Reference images', '参考图片')
  function change(next: string[]) {
    update({ references: next.length ? next : undefined, referenceMode: next.length ? mode : undefined })
  }
  function swap(i: number, j: number) {
    const next = [...ids]
    next[i] = ids[j]
    next[j] = ids[i]
    change(next)
  }
  return (
    <div className="videoRefs">
      <div className="cutTop">
        <strong>
          {label} · {ids.length}/{max}
        </strong>
        {ids.length > 0 && (
          <select
            aria-label={t('Image guidance', '图片用途')}
            value={mode}
            onChange={(e) => update({ referenceMode: e.target.value as ReferenceMode })}
          >
            <option value="reference">{t('Visual references', '画面参考')}</option>
            <option disabled={ids.length > 2} value="frames">
              {t('First and optional last frame', '首帧和可选尾帧')}
            </option>
          </select>
        )}
      </div>
      <MediaMultiCombobox assets={images} values={ids} max={max} onChange={change} imagesOnly />
      {ids.length > 0 && (
        <>
          <div className="videoRefList">
            {ids.map((id, i) => {
              const asset = images.find((m) => m.id === id)
              const role = referenceLabel(imageRole(mode, i), i, data!.locale === 'zh-CN')
              const name = asset?.name ?? id
              return (
                <div key={id} className="videoRef">
                  {asset && asset.size < maxImageBytes ? (
                    <AssetThumbnail id={id} />
                  ) : (
                    <small>{t('Check image', '检查图片')}</small>
                  )}
                  <div className="quietRowMain">
                    <strong>{role}</strong>
                    <small title={name}>{name}</small>
                  </div>
                  <div className="row">
                    {ids.length > 1 && (
                      <>
                        <button
                          className="bare"
                          aria-label={t('Move earlier', '前移') + ' · ' + role}
                          disabled={i === 0}
                          onClick={() => swap(i, i - 1)}
                        >
                          <ArrowLeft />
                        </button>
                        <button
                          className="bare"
                          aria-label={t('Move later', '后移') + ' · ' + role}
                          disabled={i === ids.length - 1}
                          onClick={() => swap(i, i + 1)}
                        >
                          <ArrowRight />
                        </button>
                      </>
                    )}
                    <button
                      className="bare"
                      aria-label={t('Remove', '移除') + ' · ' + role}
                      onClick={() => change(ids.filter((a) => a !== id))}
                    >
                      <X />
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
          <small>
            {mode === 'frames'
              ? t(
                  'The first image starts the shot. Add a second to set the last frame.',
                  '第一张图片作为首帧。添加第二张可指定尾帧。'
                )
              : t(
                  'Refer to Image 1, Image 2, etc. in the direction. Only these originals are uploaded after approval.',
                  '可在镜头描述中使用「参考图 1」「参考图 2」等。仅在批准后上传所选原图。'
                )}
          </small>
        </>
      )}
    </div>
  )
}
