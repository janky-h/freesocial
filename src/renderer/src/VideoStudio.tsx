import { useState, useEffect, useRef } from 'react'
import {
  ChevronRight,
  Clapperboard,
  Download,
  Film,
  Plus,
  ArrowLeft,
  ArrowRight,
  Scissors,
  Trash2,
  Upload,
  Sparkles
} from 'lucide-react'
import type { Output } from '../../shared/api'
import { videoSizes, cutLength, type FrameShape } from '../../shared/video'
import { brand, call, errorText, notify, openCampaignFromIdea, refresh, run, state, t } from './state'
import { EngineCombobox, MediaMultiCombobox } from './Combobox'
import { useEngineCheck, when } from './campaignParts'
import { Drawer } from './Drawer'
import { CharacterReferences } from './VideoReferences'
import { VideoBatch } from './VideoBatch'
import { VideoGeneration } from './VideoGeneration'
import { captionLayers, Monitor, type Shot, type VideoCut } from './VideoPreview'
import './video.css'

type Library = Output<'video.list'>
type Project = Library['projects'][number]
const blankShot = (): Shot => ({
  direction: '',
  caption: '',
  durationMs: 4000,
  startMs: 0,
  takes: [],
  muted: false,
  fit: 'contain'
})
function blankVideo(): Project {
  return {
    id: crypto.randomUUID(),
    brand: brand(),
    updated: 0,
    revision: 0,
    renders: [],
    cut: { title: '', script: '', shape: '9:16', shots: [] }
  }
}
export function VideoStudio() {
  const [library, list] = useState<Library>()
  const [failed, fail] = useState(false)
  const [editing, edit] = useState<Project>()
  async function reload() {
    try {
      const result = await call('video.list', { brand: brand() })
      list(result)
      fail(false)
      return result
    } catch {
      fail(true)
    }
  }
  useEffect(() => {
    void reload()
  }, [])
  return (
    <>
      <div className="heading">
        <div>
          <h1>{t('Video Studio', '视频创作')}</h1>
          <small>
            {t(
              'Build a storyboard, choose takes and render a captioned MP4.',
              '编排分镜、选择片段，导出带字幕的 MP4。'
            )}
          </small>
        </div>
        <button className="primary" disabled={!library} onClick={() => edit(blankVideo())}>
          <Plus />
          {t('New video', '新建视频')}
        </button>
      </div>
      {failed ? (
        <button onClick={() => void reload()}>{t('Retry', '重试')}</button>
      ) : !library ? (
        <p>{t('Loading…', '加载中…')}</p>
      ) : library.projects.length === 0 ? (
        <div className="empty">
          <Clapperboard />
          <h2>{t('Start with a script or a clip', '从脚本或片段开始')}</h2>
          <p>
            {t(
              'Make text cards offline, import footage, or generate a take for a single shot.',
              '离线制作文字卡片，导入素材，或单独生成镜头。'
            )}
          </p>
        </div>
      ) : (
        <div className="listCard quietCard">
          {library.projects.map((p) => (
            <button className="quietRow" key={p.id} onClick={() => edit(p)}>
              <Film className="quietIcon" />
              <div className="quietRowMain">
                <strong>{p.cut.title}</strong>
                <p>
                  {p.cut.shape} · {p.cut.shots.length} {t('shots', '个镜头')} ·{' '}
                  {cutLength(p.cut.shots) / 1000} s · v{p.revision} · {when(p.updated)}
                </p>
              </div>
              <small>
                {p.renders.length
                  ? t(`${p.renders.length} renders`, `${p.renders.length} 个成片`)
                  : t('Draft', '草稿')}
              </small>
              <ChevronRight />
            </button>
          ))}
        </div>
      )}
      {editing && (
        <Editor
          initial={editing}
          ready={!!library?.available}
          reload={reload}
          close={() => edit(undefined)}
        />
      )}
    </>
  )
}
type Tab = 'script' | 'shots' | 'batch' | 'review'
function Editor({
  initial,
  ready,
  close,
  reload
}: {
  initial: Project
  ready: boolean
  close: () => void
  reload: () => Promise<Library | undefined>
}) {
  const [saved, remember] = useState(initial)
  const [cut, change] = useState<VideoCut>(initial.cut)
  const [tab, select] = useState<Tab>(
    initial.renders.length ? 'review' : initial.cut.shots.length ? 'shots' : 'script'
  )
  const [index, focus] = useState(0)
  const [engine, pick] = useState('')
  const usable = useEngineCheck()
  const [proposal, preview] = useState<Shot[]>()
  const [discard, ask] = useState(false)
  const [output, show] = useState(initial.renders[0]?.asset)
  const [rendering, setRun] = useState('')
  const [progress, advance] = useState(0)
  const [stopping, stopped] = useState(false)
  const stop = useRef(false)
  const { shots, shape, script, title } = cut
  const shot = shots[index]
  const { id, brand: workspace } = initial
  const length = cutLength(shots)
  const dirty = JSON.stringify(cut) !== JSON.stringify(saved.cut)
  const valid =
    !!title.trim() &&
    length <= 120000 &&
    shots.every(
      (s) =>
        s.durationMs >= 500 &&
        s.durationMs <= 30000 &&
        s.durationMs % 100 === 0 &&
        s.startMs >= 0 &&
        s.startMs <= 7200000 &&
        s.startMs % 100 === 0
    )
  const playable = valid && shots.length > 0 && shots.every((s) => s.caption.trim() || s.takes.length)
  function patch(p: Partial<VideoCut>) {
    change({ ...cut, ...p })
    ask(false)
  }
  function move(to: number) {
    const list = [...shots]
    list.splice(index, 1)
    list.splice(to, 0, shot)
    patch({ shots: list })
    focus(to)
  }
  function update(p: Partial<Shot>) {
    patch({ shots: shots.map((s, i) => (i === index ? { ...s, ...p } : s)) })
  }
  async function save() {
    if (!valid) throw new Error('invalid')
    if (!dirty && saved.revision) return saved.revision
    const result = await call('video.save', { brand: workspace, id, revision: saved.revision, cut })
    remember({ ...result, renders: saved.renders })
    change(result.cut)
    ask(false)
    await reload()
    return result.revision
  }
  function plan() {
    void run(async () => {
      const result = await call('video.plan', { brand: workspace, engine, script, shape })
      preview(result.map((s) => ({ ...blankShot(), ...s })))
    })
  }
  function split() {
    const lines = script
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)
    if (lines.length > 20 || lines.some((s) => s.length > 120))
      return notify(
        t('Use up to 20 lines with 120 characters each.', '最多 20 行，每行不超过 120 个字符。'),
        true
      )
    preview(lines.map((caption) => ({ ...blankShot(), caption, direction: caption })))
  }
  async function render() {
    if (rendering || !playable) return
    const runId = crypto.randomUUID()
    stop.current = false
    stopped(false)
    setRun(runId)
    advance(0)
    try {
      const revision = await save()
      const layers = await captionLayers(cut)
      if (stop.current) throw new Error('canceled')
      const asset = await call('video.render', { brand: workspace, id, revision, runId, layers })
      await refresh()
      const fresh = (await reload())?.projects.find((p) => p.id === id)
      if (!fresh) throw new Error('storage')
      remember(fresh)
      change(fresh.cut)
      show(asset)
      notify(t('MP4 saved to Assets', 'MP4 已保存到素材库'))
    } catch (e) {
      const err = errorText(e)
      notify(err.message, err.code !== 'canceled')
    } finally {
      setRun('')
    }
  }
  useEffect(() => {
    if (!rendering) return
    const timer = setInterval(() => {
      void call('video.progress', { brand: workspace, runId: rendering })
        .then((n) => {
          if (n !== null) advance(n)
        })
        .catch(() => {})
    }, 450)
    return () => clearInterval(timer)
  }, [rendering])
  const renderInfo = saved.renders.find((r) => r.asset === output)
  const tabs = {
    script: t('Script', '脚本'),
    shots: t('Storyboard', '分镜'),
    batch: t('Batch generation', '批量生成'),
    review: t('Review & export', '成片与导出')
  }
  return (
    <Drawer
      size="editor"
      title={initial.revision ? initial.cut.title : t('New video', '新建视频')}
      dismissDisabled={!!rendering}
      close={() => {
        if (dirty) ask(true)
        else close()
      }}
      actions={
        rendering ? (
          <>
            <span role="status">
              {progress === shots.length
                ? t('Checking MP4…', '正在检查 MP4…')
                : t(`Rendering · ${progress}/${shots.length}`, `渲染中 · ${progress}/${shots.length}`)}
            </span>
            <button
              disabled={stopping}
              onClick={() => {
                stop.current = true
                stopped(true)
                void call('video.stop', { brand: workspace, runId: rendering }).catch(() =>
                  stopped(false)
                )
              }}
            >
              {t('Stop render', '停止渲染')}
            </button>
          </>
        ) : discard ? (
          <>
            <span>{t('Discard unsaved edits?', '放弃未保存的修改？')}</span>
            <button onClick={() => ask(false)}>{t('Keep editing', '继续编辑')}</button>
            <button onClick={close}>{t('Discard', '放弃')}</button>
          </>
        ) : (
          <>
            <small>{dirty ? t('Unsaved', '未保存') : saved.revision ? 'v' + saved.revision : ''}</small>
            <button
              disabled={!dirty || !valid}
              onClick={() =>
                run(async () => {
                  await save()
                  notify(t('Video project saved', '视频项目已保存'))
                })
              }
            >
              {t('Save project', '保存项目')}
            </button>
            {tab !== 'review' ? (
              <button className="primary" onClick={() => select(tab === 'script' ? 'shots' : 'review')}>
                {tab === 'script' ? tabs.shots : tabs.review}
                <ChevronRight />
              </button>
            ) : (
              <button className="primary" disabled={!playable || !ready} onClick={() => void render()}>
                <Film />
                {t('Render MP4', '渲染 MP4')}
              </button>
            )}
          </>
        )
      }
    >
      <div className="cutGroup" inert={!!rendering}>
        <div className="cutTop">
          <div className="segmented">
            {(Object.keys(tabs) as Tab[]).map((k) => (
              <button key={k} aria-pressed={tab === k} onClick={() => select(k)}>
                {tabs[k]}
              </button>
            ))}
          </div>
          <small>
            {shape} · {shots.length}/20 · {length / 1000}/120 s
          </small>
        </div>
        {!valid && tab !== 'script' && (
          <small role="alert">
            {!title.trim()
              ? t('Give your video a title on the Script tab.', '请在脚本页填写标题。')
              : t('Check shot timing and the 120 s total limit.', '请检查镜头时长及 120 秒总时长限制。')}
          </small>
        )}
        {tab !== 'review' && (
          <CharacterReferences
            ids={cut.characterReferences}
            change={(ids) => patch({ characterReferences: ids.length ? ids : undefined })}
          />
        )}
        {tab === 'script' && (
          <div className="form">
            <div className="cutFields">
              <label>
                {t('Video title', '视频标题')}
                <input
                  maxLength={120}
                  value={title}
                  onChange={(e) => patch({ title: e.target.value })}
                />
              </label>
              <label>
                {t('Frame shape', '画幅')}
                <select
                  value={shape}
                  onChange={(e) => {
                    patch({ shape: e.target.value as FrameShape })
                    preview(undefined)
                  }}
                >
                  {Object.keys(videoSizes).map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </label>
            </div>
            <label>
              {t('Script or brief', '脚本或创意简报')}
              <textarea
                rows={6}
                maxLength={20000}
                value={script}
                placeholder={t(
                  'One shot per line, or describe your idea for the planner.',
                  '每行一个镜头，或描述创意让引擎规划分镜。'
                )}
                onChange={(e) => {
                  patch({ script: e.target.value })
                  preview(undefined)
                }}
              />
            </label>
            <div className="cutTop">
              <button disabled={!script.trim()} onClick={split}>
                <Scissors />
                {t('Split by line', '按行分镜')}
              </button>
              <div className="row">
                <EngineCombobox value={engine} onChange={pick} compact />
                <button disabled={!script.trim() || !usable(engine)} onClick={plan}>
                  <Sparkles />
                  {t('Plan with AI', '智能分镜')}
                </button>
              </div>
            </div>
            {proposal && (
              <div className="cutGroup">
                <strong>{t('Storyboard preview', '分镜预览')}</strong>
                {proposal.map((s, i) => (
                  <div className="cutTask" key={i}>
                    <b>{i + 1}</b>
                    <div className="quietRowMain">
                      <strong>{s.caption}</strong>
                      {s.direction !== s.caption && <small>{s.direction}</small>}
                    </div>
                    <small>{s.durationMs / 1000} s</small>
                  </div>
                ))}
                <div className="row">
                  <button onClick={() => preview(undefined)}>{t('Dismiss', '忽略')}</button>
                  <button
                    className="primary"
                    onClick={() => {
                      patch({ shots: proposal })
                      preview(undefined)
                      focus(0)
                      select('shots')
                    }}
                  >
                    {shots.length
                      ? t('Replace storyboard and takes', '替换分镜和片段')
                      : t('Use storyboard', '使用分镜')}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
        {tab !== 'script' && (
          <>
            {tab === 'batch' && shots.length > 0 && (
              <VideoBatch
                id={id}
                cut={cut}
                revision={dirty ? 0 : saved.revision}
                valid={valid}
                save={save}
                sync={async () => {
                  if (brand() !== workspace) return
                  const fresh = (await reload())?.projects.find((p) => p.id === id)
                  if (fresh) {
                    remember(fresh)
                    change(fresh.cut)
                    ask(false)
                  }
                  await refresh()
                }}
                edit={(i) => {
                  focus(i)
                  select('shots')
                }}
                apply={(shots) => {
                  patch({ shots })
                  select('review')
                }}
              />
            )}
            {(tab !== 'batch' || !shots.length) && (
              <div className="cutTimeline" aria-label={t('Shot timeline', '镜头时间线')}>
                {shots.map((s, i) => (
                  <button
                    className="cutBlock"
                    key={i}
                    aria-pressed={i === index && tab === 'shots'}
                    onClick={() => {
                      focus(i)
                      select('shots')
                    }}
                  >
                    <small>
                      #{i + 1} · {s.durationMs / 1000} s
                    </small>
                    <span>{s.caption || s.direction || t('Untitled', '未命名')}</span>
                  </button>
                ))}
                <button
                  disabled={shots.length >= 20}
                  onClick={() => {
                    patch({ shots: [...shots, blankShot()] })
                    focus(shots.length)
                    select('shots')
                  }}
                >
                  <Plus />
                  {t('Add shot', '添加镜头')}
                </button>
              </div>
            )}
            {tab === 'shots' && shot && (
              <>
                <ShotEditor
                  shot={shot}
                  shape={shape}
                  index={index}
                  total={shots.length}
                  move={move}
                  update={update}
                  remove={() => {
                    patch({ shots: shots.filter((_, i) => i !== index) })
                    focus(Math.max(0, index - 1))
                  }}
                />
                <VideoGeneration
                  id={id}
                  index={index}
                  shot={shot}
                  update={update}
                  save={save}
                  shape={shape}
                  characterCount={cut.characterReferences?.length ?? 0}
                  onImage={async ({ saved: next, name }) => {
                    if (brand() !== workspace) return
                    if (next) {
                      remember({ ...next, renders: saved.renders })
                      change(next.cut)
                      ask(false)
                    }
                    await refresh()
                    await reload()
                    if (brand() === workspace)
                      notify(
                        next
                          ? t(
                              `Image saved to Assets and added to shot ${index + 1}.`,
                              `图片已保存到素材库并添加到镜头 ${index + 1}。`
                            )
                          : t('Saved to Assets only · ', '仅保存到素材库 · ') + name
                      )
                  }}
                  choose={(asset) =>
                    update({ takes: [asset, ...shot.takes.filter((a) => a !== asset)], startMs: 0 })
                  }
                />
              </>
            )}
            {!shots.length && (
              <small>
                {t(
                  'Add a shot or build a storyboard from your script.',
                  '请添加镜头或根据脚本创建分镜。'
                )}
              </small>
            )}
          </>
        )}
        {tab === 'review' && (
          <>
            {!ready && (
              <small role="alert">
                {t(
                  'Local rendering requires ffmpeg and ffprobe with H.264 and AAC. Supported folders',
                  '本地渲染需要支持 H.264 和 AAC 的 ffmpeg 与 ffprobe。支持以下目录'
                )}{' '}
                · /opt/homebrew/bin · /usr/local/bin · C:\ffmpeg\bin · C:\Program Files\ffmpeg\bin
              </small>
            )}
            {shots.some((s) => !s.caption.trim() && !s.takes.length) && (
              <small>{t('Each shot needs a caption or a take.', '每个镜头都需要字幕或片段。')}</small>
            )}
            <small>
              {t(
                'Render saves the project and creates a new local MP4 with burned-in captions.',
                '渲染将保存项目并生成带内嵌字幕的本地 MP4。'
              )}
            </small>
            {renderInfo && (
              <>
                <label>
                  {t('Rendered versions', '已渲染版本')}
                  <select value={output} onChange={(e) => show(e.target.value)}>
                    {saved.renders.map((r) => (
                      <option key={r.asset} value={r.asset}>
                        v{r.revision} · {when(r.created)} · {r.asset.slice(0, 6)}
                      </option>
                    ))}
                  </select>
                </label>
                {(dirty || renderInfo.revision !== saved.revision) && (
                  <small>
                    {t(
                      'This preview and both actions use an earlier cut. Render to include edits.',
                      '预览和下方操作使用旧版成片，请重新渲染以包含更改。'
                    )}
                  </small>
                )}
                <Monitor key={renderInfo.asset} asset={renderInfo.asset} />
                <div className="row">
                  <button
                    onClick={() =>
                      run(async () => {
                        const name = await call('video.export', {
                          brand: workspace,
                          asset: renderInfo.asset
                        })
                        if (name) notify(t('Exported · ', '已导出 · ') + name)
                      })
                    }
                  >
                    <Download />
                    {t('Export video & subtitles', '导出视频与字幕')}
                  </button>
                  <button
                    disabled={dirty}
                    onClick={() =>
                      openCampaignFromIdea({
                        title: renderInfo.title,
                        brief: renderInfo.script,
                        assetIds: [renderInfo.asset]
                      })
                    }
                  >
                    {t('Use in campaign', '用于企划')}
                    <ChevronRight />
                  </button>
                </div>
              </>
            )}
          </>
        )}
      </div>
    </Drawer>
  )
}

function ShotEditor({
  shot,
  shape,
  index,
  total,
  move,
  remove,
  update
}: {
  shot: Shot
  shape: FrameShape
  index: number
  total: number
  move: (to: number) => void
  remove: () => void
  update: (s: Partial<Shot>) => void
}) {
  const media = state((s) => s.data!.media)
  const take = media.find((a) => a.id === shot.takes[0])
  const clip = take?.mime.startsWith('video/')
  function choose(takes: string[]) {
    update({ takes, ...(takes[0] !== shot.takes[0] ? { startMs: 0 } : {}) })
  }
  return (
    <>
      <div className="cutTop">
        <strong>
          {t('Shot', '镜头')} {index + 1}
        </strong>
        <div className="row">
          <button className="sm" disabled={!index} onClick={() => move(index - 1)}>
            <ArrowLeft />
            {t('Earlier', '前移')}
          </button>
          <button className="sm" disabled={index === total - 1} onClick={() => move(index + 1)}>
            {t('Later', '后移')}
            <ArrowRight />
          </button>
          <button className="sm ghost" onClick={remove}>
            <Trash2 />
            {t('Remove shot', '移除镜头')}
          </button>
        </div>
      </div>
      <div className="cutGrid">
        <Monitor key={take?.id || 'card'} asset={take?.id} shape={shape} shot={shot} />
        <div className="form">
          <label>
            {t('Visual direction', '镜头描述')}
            <textarea
              maxLength={600}
              rows={3}
              value={shot.direction}
              onChange={(e) => update({ direction: e.target.value })}
            />
          </label>
          <label>
            {t('Caption', '字幕')}
            <textarea
              maxLength={120}
              rows={2}
              value={shot.caption}
              onChange={(e) => update({ caption: e.target.value })}
            />
          </label>
          <div className="cutFields">
            <label>
              {t('Duration (s)', '时长（秒）')}
              <input
                type="number"
                min=".5"
                max="30"
                step=".1"
                value={shot.durationMs / 1000}
                onChange={(e) => update({ durationMs: Math.round(Number(e.target.value) * 1000) })}
              />
            </label>
            {clip && (
              <label>
                {t('Trim start (s)', '起点（秒）')}
                <input
                  type="number"
                  min="0"
                  max="7200"
                  step=".1"
                  value={shot.startMs / 1000}
                  onChange={(e) => update({ startMs: Math.round(Number(e.target.value) * 1000) })}
                />
              </label>
            )}
            {take && (
              <label>
                {t('Framing', '构图')}
                <select
                  value={shot.fit}
                  onChange={(e) => update({ fit: e.target.value as Shot['fit'] })}
                >
                  <option value="contain">{t('Fit', '适应')}</option>
                  <option value="cover">{t('Fill', '填充')}</option>
                </select>
              </label>
            )}
          </div>
          {clip && (
            <label>
              <input
                type="checkbox"
                checked={shot.muted}
                onChange={(e) => update({ muted: e.target.checked })}
              />
              {t('Mute original sound', '原声静音')}
            </label>
          )}
        </div>
      </div>
      <div className="cutFields">
        <MediaMultiCombobox assets={media} values={shot.takes} onChange={choose} max={5} />
        <button
          disabled={shot.takes.length >= 5}
          onClick={() =>
            run(async () => {
              const file = await call('media.import', { brand: brand() })
              if (file) {
                await refresh()
                choose([file.id, ...shot.takes])
              }
            })
          }
        >
          <Upload />
          {t('Import take', '导入片段')}
        </button>
      </div>
      {take ? (
        <div className="row campWrap">
          <small>{t('Selected take', '选用片段')}</small>
          {shot.takes.map((asset, i) => (
            <button
              key={asset}
              className="sm"
              aria-pressed={!i}
              onClick={() => choose([asset, ...shot.takes.filter((a) => a !== asset)])}
            >
              {media.find((m) => m.id === asset)?.name}
            </button>
          ))}
        </div>
      ) : (
        <small>
          {t(
            'No take selected. The caption appears as a title card.',
            '未选片段时，字幕将显示为文字卡片。'
          )}
        </small>
      )}
    </>
  )
}
