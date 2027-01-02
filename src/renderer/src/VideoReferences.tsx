import { useState } from 'react'
import { ArrowLeft, ArrowRight, UsersRound, X } from 'lucide-react'
import {
  imageRole,
  imageTypes,
  maxReferences,
  maxCharacterReferences,
  maxRequestBytes,
  maxImageBytes,
  referenceLabel,
  type ReferenceMode
} from '../../shared/video'
import { Model } from './Identity'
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
  const ids = shot.references ?? []
  const mode = shot.referenceMode ?? 'reference'
  const max = mode === 'frames' ? 2 : maxReferences
  const label = t('Reference images', '参考图片')
  function change(next: string[]) {
    update({ references: next.length ? next : undefined, referenceMode: next.length ? mode : undefined })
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
      <ImagePicker
        ids={ids}
        max={max}
        change={change}
        labelFor={(i) => referenceLabel(imageRole(mode, i), i, data!.locale === 'zh-CN')}
      />
      {ids.length > 0 && (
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
      )}
    </div>
  )
}

function ImagePicker({
  ids,
  max,
  change,
  labelFor,
  label
}: {
  ids: string[]
  max: number
  change: (ids: string[]) => void
  labelFor: (i: number) => string
  label?: string
}) {
  const { data } = state()
  const [preview, expand] = useState<string>()
  const images = data!.media.filter((a) => imageTypes.includes(a.mime))
  function swap(i: number, j: number) {
    const next = [...ids]
    next[i] = ids[j]
    next[j] = ids[i]
    change(next)
  }

  return (
    <>
      <MediaMultiCombobox
        assets={images}
        values={ids}
        max={max}
        onChange={change}
        imagesOnly
        label={label}
        upward={!label}
      />
      {ids.length > 0 && (
        <div className="videoRefList">
          {ids.map((id, i) => {
            const asset = images.find((m) => m.id === id)
            const role = labelFor(i)
            const name = asset?.name ?? id
            return (
              <div key={id} className={preview === id ? 'videoRef expanded' : 'videoRef'}>
                {asset && asset.size < maxImageBytes ? (
                  <button
                    className="bare referencePreview"
                    aria-expanded={preview === id}
                    aria-label={
                      (preview === id
                        ? t('Collapse image', '收起图片')
                        : t('Enlarge image', '放大图片')) +
                      ' · ' +
                      role
                    }
                    onClick={() => expand(preview === id ? undefined : id)}
                  >
                    <AssetThumbnail id={id} />
                  </button>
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
      )}
    </>
  )
}

export function CharacterReferences({
  ids = [],
  change
}: {
  ids?: string[]
  change: (ids: string[]) => void
}) {
  const [open, setOpen] = useState(false)
  const media = state((s) => s.data!.media)
  const sizes = ids.map((id) => media.find((m) => m.id === id)?.size ?? Infinity)
  const large =
    sizes.some((s) => s >= maxImageBytes) ||
    sizes.reduce((total, size) => total + 4 * Math.ceil(size / 3), 0) >= maxRequestBytes
  const label = t('Character references', '角色参考图')
  return (
    <div className="characterRefs">
      <div className="cutTop">
        <div className="row campWrap">
          <UsersRound aria-hidden />
          <strong>
            {label} · {ids.length}/{maxCharacterReferences}
          </strong>
          <small>{t('All shots', '全部镜头')}</small>
          <Model provider="seedream" model="Seedream 4.5" />
        </div>
        <button className="sm" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open
            ? t('Hide references', '收起参考图')
            : ids.length
              ? t('Manage characters', '管理角色')
              : t('Choose characters', '选择角色')}
        </button>
      </div>
      {open && (
        <>
          <small>
            {t(
              'Choose character images from Assets. Each approved image request sends these originals and asks the model to preserve their appearance. Use Image 1, Image 2, etc. in your prompts to identify characters.',
              '从素材库选择角色图片。每次批准生成图片后，都会上传这些原图并要求模型保持角色外观一致。可在图片提示词中用「图 1」「图 2」等指明角色。'
            )}
          </small>
          <ImagePicker
            ids={ids}
            max={maxCharacterReferences}
            change={change}
            label={label}
            labelFor={(i) => t('Image ', '图 ') + (i + 1)}
          />
        </>
      )}
      {large && (
        <small role="alert">
          {t(
            'Keep each character image under 30 MB and the complete encoded request under 64 MB.',
            '每张角色参考图须小于 30 MB，编码后请求总量须小于 64 MB。'
          )}
        </small>
      )}
    </div>
  )
}
