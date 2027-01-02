import { useEffect, useState } from 'react'
import { ImagePlus } from 'lucide-react'
import type { Output } from '../../shared/api'
import { maxReferences, referenceSizes, seedanceRegions, type FrameShape } from '../../shared/video'
import { brand, call, run, t } from './state'
import { Model } from './Identity'
import type { Shot } from './VideoPreview'

export function ReferenceGenerator({
  id,
  index,
  shot,
  shape,
  characterCount,
  config,
  update,
  save,
  onImage
}: {
  id: string
  index: number
  shot: Shot
  shape: FrameShape
  characterCount: number
  config?: Output<'video.settings'>
  update: (patch: Partial<Shot>) => void
  save: () => Promise<number>
  onImage: (result: Output<'video.generateImage'>) => Promise<void>
}) {
  const [open, expand] = useState(false)
  const [pending, setPending] = useState<Output<'video.imagePending'>>()
  const [failed, fail] = useState(false)
  const prompt = shot.imagePrompt ?? shot.direction
  const full = (shot.references?.length ?? 0) >= (shot.referenceMode === 'frames' ? 2 : maxReferences)
  async function load() {
    try {
      setPending(await call('video.imagePending', { brand: brand(), id }))
      fail(false)
    } catch {
      fail(true)
    }
  }
  useEffect(() => {
    void load()
  }, [id])
  function generate() {
    if (!config?.configured || pending !== null || !prompt.trim()) return
    void run(async () => {
      const workspace = brand()
      const revision = await save()
      try {
        const result = await call('video.generateImage', {
          brand: workspace,
          id,
          shot: index,
          revision,
          configRevision: config.revision
        })
        await onImage(result)
      } finally {
        await load()
      }
    })
  }
  if (failed) return <button onClick={load}>{t('Retry image status', '重新查询图片状态')}</button>
  if (pending)
    return (
      <div className="videoRefs" role="status">
        <div className="row campWrap">
          <Model provider="seedream" model={seedanceRegions[pending.region].imageModel} />
          <small>
            #{pending.shot + 1} · v{pending.revision} · {new Date(pending.created).toLocaleString()}
          </small>
        </div>
        {pending.running ? (
          <button onClick={load}>{t('Refresh image status', '刷新图片状态')}</button>
        ) : (
          <>
            <small>
              {t(
                'Image submission uncertain. Check the provider console for this request and any charges before generating again.',
                '图片提交结果未知。请先在服务商控制台核对本次生成及计费记录，再生成新图片。'
              )}
            </small>
            <button
              onClick={() =>
                run(async () => {
                  await call('video.imageReviewed', {
                    brand: brand(),
                    id,
                    request: pending.request,
                    checked: true
                  })
                  await load()
                })
              }
            >
              {t('I checked the provider record', '我已核对服务商记录')}
            </button>
          </>
        )}
      </div>
    )
  return (
    <div className="videoRefs">
      <div className="row campWrap">
        <button className="sm" aria-expanded={open} onClick={() => expand(!open)}>
          <ImagePlus />
          {open ? t('Hide image prompt', '收起图片提示词') : t('Generate reference', '生成参考图')}
        </button>
        <Model provider="seedream" model="Seedream 4.5" />
        <small>{referenceSizes[shape].replace('x', ' × ')}</small>
      </div>
      {open && (
        <>
          <div className="form">
            <label>
              {t('Image prompt', '图片提示词')} · #{index + 1}
              <textarea
                className="imagePrompt"
                rows={3}
                maxLength={1200}
                value={prompt}
                placeholder={t('Describe the subject, lighting and composition', '描述主体、光线和构图')}
                onChange={(e) => update({ imagePrompt: e.target.value })}
              />
            </label>
          </div>
          <div className="row campWrap">
            <button
              disabled={!config?.configured || pending !== null || !prompt.trim()}
              onClick={generate}
            >
              <ImagePlus />
              {t('Save & generate image', '保存并生成图片')}
            </button>
            {shot.imagePrompt !== undefined && (
              <button className="sm" onClick={() => update({ imagePrompt: undefined })}>
                {t('Use shot direction', '使用镜头描述')}
              </button>
            )}
          </div>
          <small>
            {!config?.configured
              ? t('Set up the regional key above to generate images.', '请先在上方设置区域密钥。')
              : full
                ? t(
                    'References full. Saves to Assets only. Charges apply.',
                    '参考图已满，仅保存到素材库。需付费。'
                  )
                : t(
                    'Saves to Assets and adds to this shot. Charges apply.',
                    '保存到素材库并添加到当前镜头。需付费。'
                  )}
          </small>
          {characterCount > 0 && (
            <small>
              {t(
                `Includes shared character images · ${characterCount}`,
                `将上传 ${characterCount} 张共用角色参考图`
              )}
            </small>
          )}
        </>
      )}
    </div>
  )
}
