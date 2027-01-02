import { useEffect, useRef, useState } from 'react'
import { AlertCircle, CheckCircle2, RefreshCw } from 'lucide-react'
import { postSyncJobId, postSyncSteps, type PostSyncStep } from '../../shared/accountCenter'
import type { Output } from '../../shared/api'
import type { Account, PreviewProgress } from '../../shared/types'
import { AccountPreview } from './AccountPreview'
import { AccountCombobox, EngineCombobox } from './Combobox'
import { Drawer } from './Drawer'
import { AccountName, DS } from './Identity'
import { Identity, useEngineReady } from './Social'
import { observeSync, SyncTimeline } from './SyncProgress'
import { brand, call, errorMessage, errorText, state, t } from './state'

type Progress = {
  account: Account
  step: PostSyncStep
  detail?: string
  preview?: PreviewProgress
  result?: Output<'posts.sync'>
  failure?: string
}
const steps = Object.keys(postSyncSteps) as PostSyncStep[]

function failureMessage(e: unknown) {
  const { code, message } = errorText(e)
  switch (code) {
    case 'needs-auth':
      return t(
        'Sign in to the account in DSphere Browser, then retry the sync.',
        '请在 DSphere 浏览器中登录该账号后重试同步。'
      )
    case 'unsupported':
      return t(
        'No supported published links were available. Check the account’s published posts in DSphere Browser.',
        '未读取到支持的已发布内容链接，请在 DSphere 浏览器中检查账号的作品列表。'
      )
    case 'denied':
      return t(
        'Could not verify this account or its access. Check the selected DSphere account and browser binding.',
        '无法核实账号或访问权限。请检查所选 DSphere 账号和浏览器绑定。'
      )
    case 'stale':
      return t(
        'The account or page changed. Check the binding before trying again.',
        '账号或页面已更改，请检查绑定后重试。'
      )
    case 'timeout':
      return t(
        'Sync timed out. Check the engine and DSphere connection, then try again.',
        '同步超时，请检查引擎和 DSphere 连接后重试。'
      )
    default:
      return message
  }
}

export function SyncPosts({
  accounts,
  initial,
  post,
  close,
  reload
}: {
  accounts: Account[]
  initial: string
  post?: Output<'social.posts'>[number]
  close: () => void
  reload: () => Promise<void>
}) {
  const { data, profile, agentScan } = state()
  const locale = data!.locale
  const [id, select] = useState(initial)
  const [engine, pick] = useState(post?.engine || data?.automationBinding?.engine || profile)
  const ready = useEngineReady(engine)
  const account = accounts.find((a) => a.id === id)
  const [progress, setProgress] = useState<Progress>()
  const stop = useRef<(() => void) | null>(null)
  useEffect(() => {
    if (post) void start()
    return () => stop.current?.()
  }, [])
  function dismiss() {
    stop.current?.()
    close()
  }
  async function start() {
    if (stop.current || !account?.instance || (!post && !ready)) return
    const workspace = brand()
    const instance = account.instance
    const requestId = crypto.randomUUID()
    const jobId = postSyncJobId(requestId)
    let closed = false
    setProgress({ account, step: 'queued' })
    const off = observeSync({ workspace, id, instance, requestId, jobId }, postSyncSteps, (change) => {
      if (!closed) setProgress((p) => p && { ...p, ...change })
    })
    stop.current = () => {
      if (closed) return
      closed = true
      off()
      window.social.cancel(jobId)
    }
    try {
      const result = await call('posts.sync', {
        brand: workspace,
        id,
        instance,
        workId: account.workId ?? null,
        engine,
        ...(post ? { postUrl: post.url } : {}),
        requestId
      })
      if (closed || brand() !== workspace) return
      setProgress((p) => p && { ...p, step: 'save', result })
      void reload()
    } catch (e) {
      if (!closed && workspace === brand()) {
        if (errorText(e).code === 'canceled') {
          if (post) close()
          else setProgress(undefined)
        } else setProgress((p) => p && { ...p, preview: undefined, failure: failureMessage(e) })
      }
    } finally {
      if (!closed) off()
      stop.current = null
    }
  }

  if (progress) {
    const { preview, step, detail, result, failure } = progress
    const running = !result && !failure
    const live =
      running &&
      (step === 'account' ||
        step === 'open' ||
        step === 'locate' ||
        step === 'collect' ||
        step === 'details')
    const timeline = (
      <SyncTimeline
        steps={post ? ['queued', 'approve', 'account', 'details', 'save'] : steps}
        detail={(key) => {
          if (key === 'details' && result?.listingLikes)
            return <small>{t('Listing only', '仅列表数据')}</small>
          if (key === 'details' && result)
            return (
              <small>
                {result.readings} / {result.synced}
              </small>
            )
          if (key === step && running && detail) return <small>{detail}</small>
        }}
        labels={postSyncSteps}
        step={step}
        running={running}
        failure={failure}
        warning={
          result && (result.listingLikes || result.limited || result.unavailable.length)
            ? 'details'
            : undefined
        }
      />
    )
    return (
      <Drawer
        title={post ? t('Refresh metrics', '刷新数据') : t('Sync posts', '同步作品')}
        close={dismiss}
      >
        <div className="openingPanel syncPanel">
          <div className="row">
            <div className="push">
              <AccountName account={progress.account} />
            </div>
            <small className="row">
              <DS />
              {progress.account.workId ? t('Work Portal', '工作门户') : t('Default session', '默认会话')}
            </small>
          </div>
          {post && <small className="postLink">{post.title || post.url}</small>}
          {!failure && (
            <AccountPreview
              frame={preview?.stage === 'frame' ? preview : undefined}
              live={live && !!preview && preview.stage !== 'preview-unavailable'}
              unavailable={
                !!result ||
                preview?.stage === 'preview-unavailable' ||
                step === 'validate' ||
                step === 'save'
              }
            />
          )}
          {result ? (
            <details className="syncSummary">
              <summary>
                {t('Sync progress', '同步进度')} · {t('Completed', '已完成')}
              </summary>
              {timeline}
            </details>
          ) : (
            timeline
          )}
          {failure && (
            <div role="alert" className="openingResult failed">
              <div className="row">
                <AlertCircle />
                <b>
                  {t('Sync failed', '同步失败')} · {postSyncSteps[step][locale]}
                </b>
              </div>
              {failure}
            </div>
          )}
          {result && (
            <div role="status" className={'openingResult ' + (result.partial ? 'attention' : 'success')}>
              <div className="row">
                {result.partial ? <AlertCircle /> : <CheckCircle2 />}
                <b>
                  {result.listingLikes
                    ? t('Account listing refreshed', '已刷新账号作品列表数据')
                    : post
                      ? t('Post data saved locally', '作品数据已保存到本机')
                      : t(
                          `Synced ${result.synced} ${result.synced === 1 ? 'post' : 'posts'}`,
                          `已同步 ${result.synced} 条内容`
                        )}
                </b>
              </div>
              <div>
                {result.listingLikes
                  ? t(
                      `Likes from the account listing · ${result.listingLikes}. Earlier article readings are unchanged.`,
                      `账号作品列表点赞数 · ${result.listingLikes}。已保留之前的文章页数据。`
                    )
                  : t(
                      `Readings saved ${result.readings} of ${result.synced} · Comments captured ${result.comments}`,
                      `已保存数据 ${result.readings} / ${result.synced} · 采集评论 ${result.comments} 条`
                    )}
              </div>
              {result.articleError && (
                <div>
                  {result.articleError === 'post-metrics-unavailable' ||
                  result.articleError === 'unsupported'
                    ? t(
                        'The article did not expose complete metrics or comments.',
                        '文章页未提供完整互动数据或留言。'
                      )
                    : errorMessage(result.articleError)}
                </div>
              )}
              {!!result.limited && (
                <div>{t(`Partial readings ${result.limited}`, `部分采集 ${result.limited} 条`)}</div>
              )}
              {!!result.unavailable.length && (
                <details>
                  <summary>
                    {t(
                      `Unavailable posts (${result.unavailable.length})`,
                      `无法读取的作品（${result.unavailable.length}）`
                    )}
                  </summary>
                  {result.unavailable.map((url) => (
                    <div className="postLink" key={url}>
                      {url}
                    </div>
                  ))}
                </details>
              )}
              {result.partial && !result.listingLikes
                ? t(
                    'Some rows or fields were unavailable, or the read limit was reached.',
                    '部分内容或字段不可用，或已达到单次读取上限。'
                  )
                : null}
            </div>
          )}
          <div className="row openingActions">
            <small className="push" role="status">
              {running ? postSyncSteps[step][locale] + '…' : <Identity id={engine} />}
            </small>
            {failure ? (
              <>
                <button onClick={() => (post ? close() : setProgress(undefined))}>
                  {t('Back', '返回')}
                </button>
                <button className="primary" disabled={!account || !ready} onClick={start}>
                  <RefreshCw />
                  {t('Try again', '重试')}
                </button>
              </>
            ) : (
              <button onClick={dismiss}>
                {running ? t('Stop sync', '停止同步') : t('Done', '完成')}
              </button>
            )}
          </div>
        </div>
      </Drawer>
    )
  }

  if (post) return null
  return (
    <Drawer
      title={t('Sync posts', '同步作品')}
      close={dismiss}
      actions={
        <button className="primary" onClick={start} disabled={!account || !ready}>
          <DS />
          {t('Sync via DSphere', '通过 DSphere 同步')}
        </button>
      }
    >
      <div className="stacked">
        <div className="formSection">
          <h3 className="row">
            <DS />
            {t('DSphere Browser', 'DSphere 浏览器')}
          </h3>
          <small>
            {t(
              'Read up to 20 recent posts, their engagement metrics and up to 20 visible comments per post. Each reading is saved by day.',
              '读取最多 20 条近期作品的互动数据及每条作品最多 20 条可见评论，按日保存到本机。'
            )}
          </small>
        </div>
        <div className="formSection">
          <h3>{t('Account', '账号')}</h3>
          <AccountCombobox
            accounts={accounts}
            value={id}
            onChange={select}
            ariaLabel={t('Account to sync', '同步账号')}
          />
        </div>
        <div className="formSection">
          <h3>{t('Sync engine', '同步引擎')}</h3>
          <EngineCombobox value={engine} onChange={pick} ariaLabel={t('Sync engine', '同步引擎')} />
          {engine && !ready && (
            <small role="status">
              {agentScan === 'scanning'
                ? t('Checking local agents…', '正在检查本地智能体…')
                : t(
                    'Choose an available engine or check Agents & models.',
                    '请选择可用的引擎，或检查“智能体与模型”设置。'
                  )}
            </small>
          )}
          <small>
            {t(
              'This read-only sync uses the selected engine. Provider fees may apply.',
              '本次只读同步将使用所选引擎，服务商可能收取费用。'
            )}
          </small>
        </div>
      </div>
    </Drawer>
  )
}
