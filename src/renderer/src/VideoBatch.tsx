import { useEffect, useState } from 'react'
import { Film, ImagePlus, ListChecks } from 'lucide-react'
import type { Input, Output } from '../../shared/api'
import { batchIssue, referenceSizes } from '../../shared/video'
import { brand, call, errorText, get, notify, refresh, run, t } from './state'
import { Model } from './Identity'
import { VideoConnection } from './VideoProvider'
import type { VideoCut } from './VideoPreview'
import { AssetThumbnail } from './AssetThumbnail'

type Progress = Output<'video.batchStatus'>
type Stage = Input<'video.batch'>['stage']
const waiting = (data: Progress) =>
  data.rows.flatMap(({ job }) =>
    job && (job.status === 'running' || job.status === 'queued') ? [job] : []
  )
export function VideoBatch({
  id,
  cut,
  revision,
  valid,
  save,
  sync,
  edit,
  apply
}: {
  id: string
  cut: VideoCut
  revision: number
  valid: boolean
  save: () => Promise<number>
  sync: () => Promise<void>
  edit: (i: number) => void
  apply: (shots: VideoCut['shots']) => void
}) {
  const [config, configure] = useState<Output<'video.settings'>>()
  const [data, show] = useState<Progress>()
  const [error, fail] = useState(false)
  const [stage, setStage] = useState<Stage>()
  const [watch, track] = useState(false)
  const workspace = brand()
  async function load() {
    const next = await call('video.batchStatus', { brand: workspace, id })
    if (brand() !== workspace) throw new Error('stale')
    const library = get().data?.media
    if (next.rows.some((r) => r.image && !library?.some((m) => m.id === r.image))) await refresh()
    show(next)
    fail(false)
    return next
  }
  useEffect(() => {
    void load().catch(() => fail(true))
  }, [workspace, id])
  useEffect(() => {
    if (!stage && !data?.busy) return
    const timer = setInterval(() => void load().catch(() => {}), 1000)
    return () => clearInterval(timer)
  }, [stage, data?.busy])
  // Only watch after an explicit submission or resume. Each pass is read-only at the provider.
  useEffect(() => {
    if (!watch) return
    let stopped = false,
      remaining = 30
    let timer: ReturnType<typeof setTimeout>
    async function poll() {
      try {
        const rows = waiting(await load())
        for (const job of rows) {
          if (stopped || brand() !== workspace) return
          const result = await call('video.check', { brand: workspace, id: job.id })
          if (result.asset) await refresh()
        }
        if (stopped) return
        const next = await load()
        if (waiting(next).length && --remaining > 0) timer = setTimeout(poll, 10000)
        else track(false)
      } catch (e) {
        if (!stopped) {
          track(false)
          notify(errorText(e).message, true)
          void load().catch(() => fail(true))
        }
      }
    }
    timer = setTimeout(poll, 0)
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [watch, workspace, id])

  function submit(action: Stage) {
    if (!config || !data) return
    void run(async () => {
      const saved = await save()
      setStage(action)
      let sent = false
      try {
        await call('video.batch', {
          brand: workspace,
          id,
          revision: saved,
          configRevision: config.revision,
          stage: action,
          token: data.token
        })
        sent = true
      } finally {
        setStage(undefined)
        await sync()
        const next = await load()
        if (sent && action === 'clips' && waiting(next).length) track(true)
      }
    })
  }
  if (error)
    return <button onClick={() => run(load)}>{t('Retry batch status', '重新加载批量进度')}</button>
  if (!data) return <small>{t('Loading…', '加载中…')}</small>
  const shots = cut.shots
  const current =
    !!data.token && (revision === data.revision || (!!stage && stage !== 'clips' && data.busy))
  const rows = current ? data.rows : []
  const images = rows.filter((r) => r.image).length
  const done = rows.filter((r) => r.job?.asset).length
  const missing = rows.filter((r) => !r.job || r.job.status === 'failed').length
  const jobs = waiting(data)
  const removed = rows.some((r) => r.job?.status === 'saved' && !r.job.asset)
  const submitted = rows.filter((r) => r.job && r.job.status !== 'failed').length
  const uncertain = data.rows.some((r) => r.job?.status === 'unknown')
  const full = shots.some((s, i) => s.takes.length >= 5 && !s.takes.includes(rows[i]?.job?.asset ?? ''))
  const disabled =
    !valid ||
    !!stage ||
    !config?.configured ||
    !!data.pending ||
    watch ||
    data.busy ||
    shots.some((s) => batchIssue(s))
  const finished = done === shots.length
  const canResume = current && images < shots.length && !rows.some((r) => r.job)
  const completedImages = current && images === shots.length
  const labels = {
    direction: t('Enter a direction without command flags.', '请填写镜头描述，勿包含命令参数。'),
    duration: t('Shorten to 15 seconds or less.', '请将时长缩短到 15 秒以内。'),
    prompt: t('Enter an image prompt.', '请填写图片提示词。'),
    saved: t('Saved', '已保存'),
    queued: t('Queued', '排队中'),
    running: t('Generating', '生成中'),
    unknown: t('Uncertain', '结果未知'),
    failed: t('Failed', '失败')
  }
  return (
    <div className="cutGroup">
      <div className="row campWrap">
        <VideoConnection onLoad={configure} />
      </div>
      <div className="batchSteps">
        <div>
          <strong>
            {t('1. Reference images', '1. 生成参考图')} · {images}/{shots.length}
          </strong>
          <Model provider="seedream" model="Seedream 4.5" />
          <small>
            {referenceSizes[cut.shape].replace('x', ' × ')} ·{' '}
            {t('One per shot, saved to Assets', '每个镜头一张，保存到素材库')}
          </small>
          <button
            disabled={disabled || !!data.blocked.length || (completedImages && !finished && !removed)}
            onClick={() => submit(canResume ? 'images' : 'start')}
          >
            <ImagePlus />
            {canResume
              ? t('Resume images', '继续生成图片')
              : completedImages && !finished && !removed
                ? t('Images ready', '图片已就绪')
                : data.token
                  ? t('Start new batch', '重新批量生成')
                  : t('Generate all images', '生成全部图片')}
          </button>
        </div>
        <div>
          <strong>
            {t('2. Video clips', '2. 生成视频片段')} · {done}/{shots.length}
          </strong>
          <Model provider="seedance" model="Seedance 2.0" />
          <small>
            {t(
              '720p · Only the matching batch image is uploaded.',
              '720p · 仅上传本批次对应镜头的图片。'
            )}
          </small>
          <button
            disabled={disabled || images !== shots.length || !missing || uncertain}
            onClick={() => submit('clips')}
          >
            <Film />
            {missing && missing !== shots.length
              ? t('Generate remaining clips', '生成剩余片段')
              : finished
                ? t('Clips saved', '片段已保存')
                : jobs.length && !missing
                  ? t('Clips submitted', '片段已提交')
                  : t('Generate all clips', '生成全部片段')}
          </button>
        </div>
      </div>
      <small>
        {t(
          'Each stage saves the project and asks for approval. Charges apply per request. Stopping leaves submitted work with the provider.',
          '每一步都会先保存项目，再请求批准。按次计费。停止后，已提交的任务仍可能继续运行。'
        )}
      </small>
      {stage && (
        <div role="status">
          {stage === 'clips'
            ? t('Submitting clips', '正在提交片段')
            : t('Generating images', '正在生成图片')}{' '}
          · {stage === 'clips' ? submitted : images}/{shots.length}
          {data.pending ? ' · #' + (data.pending.shot + 1) : ''}
        </div>
      )}
      {!stage && removed && (
        <small role="status">
          {t(
            'A saved clip was removed from Assets. Generate a replacement in Storyboard or start a new batch.',
            '已有片段从素材库移除。请在分镜页单独补充或重新批量生成。'
          )}
        </small>
      )}
      {!stage && !!data.token && !current && (
        <small role="status">
          {t(
            'The storyboard changed. Earlier results stay in Assets. Start a new batch for this version.',
            '分镜已修改，之前的结果保留在素材库中。请为当前版本重新生成。'
          )}
        </small>
      )}
      {!stage && data.pending && (
        <small role="alert">
          {t('Check the image request in Storyboard before continuing.', '请先前往分镜页核对图片请求。')}
        </small>
      )}
      {!stage && (uncertain || data.blocked.length > jobs.length) && (
        <small role="alert">
          {t(
            'Review unresolved clip tasks in Storyboard and the provider console.',
            '请在分镜页和服务商控制台核对未完成的片段任务。'
          )}
        </small>
      )}
      {jobs.length > 0 && !stage && (
        <div className="row campWrap">
          <button disabled={!watch && !config?.configured} onClick={() => track(!watch)}>
            {watch ? t('Stop checks', '停止查询') : t('Check all clips', '查询全部片段')}
          </button>
          <small>
            {t(
              'Checks stop after 30 passes or when you leave this tab.',
              '最多查询 30 轮，离开本页将停止查询。'
            )}
          </small>
        </div>
      )}
      {finished && (
        <div className="row campWrap">
          <button
            className="primary"
            disabled={full}
            onClick={() =>
              apply(
                shots.map((shot, i) => {
                  const asset = rows[i].job!.asset!
                  return {
                    ...shot,
                    startMs: 0,
                    takes: [asset, ...shot.takes.filter((a) => a !== asset)]
                  }
                })
              )
            }
          >
            <ListChecks />
            {t('Use all clips', '使用全部片段')}
          </button>
          {full && (
            <small>
              {t(
                'A shot already has five takes. Choose clips individually in Storyboard.',
                '有镜头已包含五个片段。请在分镜页逐个选择。'
              )}
            </small>
          )}
        </div>
      )}
      <div className="batchRows">
        {shots.map((shot, i) => {
          const issue = batchIssue(shot)
          const row = rows[i]
          const job = row?.job
          return (
            <div className="cutTask" key={i}>
              <b>#{i + 1}</b>
              {row?.image && <AssetThumbnail key={row.image} id={row.image} />}
              <div className="quietRowMain">
                <strong>{shot.direction || t('Missing direction', '缺少镜头描述')}</strong>
                {shot.imagePrompt !== undefined && (
                  <small>
                    {t('Image', '图片')} · {shot.imagePrompt}
                  </small>
                )}
                {issue ? (
                  <small role="alert">{labels[issue]}</small>
                ) : (
                  <small>
                    {Math.max(4, Math.ceil(shot.durationMs / 1000))} s ·{' '}
                    {data.pending?.running && data.pending.shot === i
                      ? t('Generating image', '正在生成图片')
                      : job
                        ? job.status === 'unknown' && stage === 'clips'
                          ? t('Submitting', '正在提交')
                          : job.status === 'saved' && !job.asset
                            ? t('Clip removed', '片段已移除')
                            : labels[job.status]
                        : row?.image
                          ? t('Image saved', '图片已保存')
                          : t('Awaiting image', '等待生成图片')}
                  </small>
                )}
              </div>
              <button className="sm" onClick={() => edit(i)}>
                {t('View shot', '查看镜头')}
              </button>
            </div>
          )
        })}
      </div>
    </div>
  )
}
