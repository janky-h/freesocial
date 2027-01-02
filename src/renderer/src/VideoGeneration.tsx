import { useState, useEffect } from 'react'
import { Sparkles } from 'lucide-react'
import { type Output } from '../../shared/api'
import { brand, call, errorText, notify, refresh, run, state, t } from './state'
import { Model } from './Identity'
import { VideoConnection } from './VideoProvider'
import type { Shot } from './VideoPreview'
import { ReferenceGenerator } from './ReferenceGenerator'
import { VideoReferences } from './VideoReferences'
import {
  type FrameShape,
  seedanceRegions,
  referenceLabel,
  maxImageBytes,
  maxRequestBytes
} from '../../shared/video'

type Job = Output<'video.tasks'>[number]
export function VideoGeneration({
  id,
  index,
  shot,
  shape,
  characterCount,
  onImage,
  update,
  save,
  choose
}: {
  id: string
  index: number
  shot: Shot
  shape: FrameShape
  characterCount: number
  onImage: (result: Output<'video.generateImage'>) => Promise<void>
  update: (patch: Partial<Shot>) => void
  save: () => Promise<number>
  choose: (asset: string) => void
}) {
  const [config, configure] = useState<Output<'video.settings'>>()
  const [jobs, setJobs] = useState<Job[]>([])
  const [watch, track] = useState<{ job: string; remaining: number }>()
  const [checking, checkingTask] = useState('')
  const [loaded, ready] = useState(false)
  const [failed, fail] = useState(false)
  const media = state((s) => s.data?.media)
  const zh = state((s) => s.data?.locale === 'zh-CN')
  async function reload() {
    const rows = await call('video.tasks', { brand: brand(), id })
    setJobs(rows)
    ready(true)
    fail(false)
  }
  useEffect(() => {
    void reload().catch(() => fail(true))
  }, [id])
  const pending = jobs.some(
    (j) => j.shot === index && ['unknown', 'running', 'queued'].includes(j.status)
  )
  const seconds = Math.max(4, Math.ceil(shot.durationMs / 1000))
  const refs = shot.references ?? []
  const sizes = refs.map((id) => media?.find((m) => m.id === id)?.size ?? Infinity)
  const oversized =
    sizes.some((n) => n >= maxImageBytes) ||
    sizes.reduce((sum, n) => sum + 4 * Math.ceil(n / 3), 0) >= maxRequestBytes
  const ok =
    !oversized && loaded && config?.configured && !pending && !!shot.direction.trim() && seconds <= 15
  function generate() {
    if (!ok || !config) return
    void run(async () => {
      const revision = await save()
      try {
        const job = await call('video.generate', {
          brand: brand(),
          id,
          revision,
          shot: index,
          configRevision: config.revision
        })
        if (job.remote) track({ job: job.id, remaining: 30 })
      } finally {
        await reload()
      }
    })
  }
  // Only follow an explicitly submitted or resumed task. Opening a project is offline.
  useEffect(() => {
    if (!watch || checking) return
    const workspace = brand()
    const timer = setTimeout(
      async () => {
        checkingTask(watch.job)
        try {
          const result = await call('video.check', { brand: workspace, id: watch.job })
          if (brand() !== workspace) return
          setJobs((rows) => rows.map((row) => (row.id === result.id ? result : row)))
          const pending = result.status === 'queued' || result.status === 'running'
          track((active) =>
            active === watch && pending && watch.remaining > 1
              ? { ...watch, remaining: watch.remaining - 1 }
              : undefined
          )
          if (result.asset) {
            await refresh()
            if (brand() === workspace)
              notify(t('Take saved to Assets. Select it to use it.', '片段已保存到素材库，请选择使用。'))
          }
        } catch (e) {
          track(undefined)
          if (brand() === workspace) notify(errorText(e).message, true)
        } finally {
          checkingTask('')
        }
      },
      watch.remaining === 31 ? 0 : 10000
    )
    return () => clearTimeout(timer)
  }, [watch, checking])
  const labels = {
    queued: t('Queued', '排队中'),
    running: t('Generating', '生成中'),
    failed: t('Failed or expired', '失败或已过期'),
    saved: t('Saved', '已保存'),
    unknown: t(
      'Submission uncertain. Check the provider console before any further work.',
      '提交结果未知，请先在服务商控制台核实。'
    )
  }
  return (
    <div className="cutGroup">
      <div className="row campWrap">
        <VideoConnection onLoad={configure} />
      </div>
      <VideoReferences key={index} shot={shot} update={update} />
      <ReferenceGenerator
        id={id}
        index={index}
        shot={shot}
        shape={shape}
        characterCount={characterCount}
        config={config}
        update={update}
        save={save}
        onImage={onImage}
      />
      {oversized && (
        <small role="alert">
          {t(
            'Keep each image under 30 MB and the encoded request under 64 MB.',
            '单张图片须小于 30 MB，编码后的请求总量须小于 64 MB。'
          )}
        </small>
      )}
      <div className="row campWrap">
        <button disabled={!ok} onClick={generate}>
          <Sparkles />
          {t('Save & generate take', '保存并生成片段')}
        </button>
        <Model provider="seedance" model="Seedance 2.0" />
        <small>
          {seconds > 15
            ? t('Shorten the shot to 15 s or less.', '请将镜头缩短到 15 秒以内。')
            : refs.length
              ? t(
                  `Direction + ${refs.length} ${refs.length === 1 ? 'image' : 'images'} · ${seconds} s · 720p · Charges apply`,
                  `镜头描述 + ${refs.length} 张图片 · ${seconds} 秒 · 720p · 需付费`
                )
              : t(
                  `Direction only · ${seconds} s · 720p · Charges apply`,
                  `仅发送镜头描述 · ${seconds} 秒 · 720p · 需付费`
                )}
        </small>
      </div>
      {failed && <button onClick={() => run(reload)}>{t('Retry task history', '重新加载任务')}</button>}
      {jobs.length > 0 && (
        <small>
          {t(
            'Checks run every 10 seconds for up to 5 minutes. Closing this tab stops checks. Remote jobs may still incur charges.',
            '每 10 秒查询一次，最多 5 分钟。离开分镜页会停止查询，远程任务仍可能计费。'
          )}
        </small>
      )}
      {jobs.map((job) => {
        const active = ['queued', 'running'].includes(job.status)
        const available = !!job.asset && media?.some((a) => a.id === job.asset)
        return (
          <div key={job.id} className="cutTask">
            <div className="quietRowMain">
              <div className="row campWrap">
                <Model provider="seedance" model={seedanceRegions[job.region].model} />
                <small>
                  #{job.shot + 1} · v{job.revision} ·{' '}
                  {job.status === 'saved' && !available
                    ? t('Asset removed', '素材已删除')
                    : labels[job.status]}
                </small>
              </div>
              <small title={job.prompt}>{job.prompt}</small>
              {job.images.length > 0 && (
                <small>
                  {job.images
                    .map((image, i) => referenceLabel(image.role, i, zh) + ' · ' + image.name)
                    .join(' / ')}
                </small>
              )}
              {active && <small>{job.remote}</small>}
            </div>
            {active &&
              (config?.configured && config.region === job.region ? (
                watch?.job === job.id ? (
                  <button className="sm" onClick={() => track(undefined)}>
                    {t('Stop checks', '停止查询')}
                  </button>
                ) : (
                  <button
                    className="sm"
                    disabled={!!checking}
                    onClick={() => track({ job: job.id, remaining: 31 })}
                  >
                    {t('Check task', '查询任务')}
                  </button>
                )
              ) : (
                <small>{t('Restore the regional key', '请恢复对应区域的密钥')}</small>
              ))}
            {available && (
              <button
                className="sm"
                disabled={
                  shot.takes[0] === job.asset ||
                  (shot.takes.length >= 5 && !shot.takes.includes(job.asset!))
                }
                onClick={() => choose(job.asset!)}
              >
                {t('Use take', '使用片段')}
              </button>
            )}
          </div>
        )
      })}
    </div>
  )
}
