import { useState, useEffect } from 'react'
import type { Output } from '../../shared/api'
import type { Code, PreviewProgress } from '../../shared/types'
import { AccountCombobox, EngineCombobox } from './Combobox'
import { AccountPreview } from './AccountPreview'
import { Drawer } from './Drawer'
import { AccountName } from './Identity'
import { accountAutomated, useEngineReady } from './Social'
import { call, errorMessage, run, state, t } from './state'

type Status = Output<'briefing.status'>
export function routineLabel(status: string) {
  const labels: Record<string, string> = {
    done: t('Completed', '已完成'),
    partial: t('Partial', '部分完成'),
    failed: t('Failed', '失败'),
    stopping: t('Stopping…', '停止中…'),
    running: t('Running', '运行中'),
    pending: t('Pending', '等待中'),
    reading: t('Reading', '读取中'),
    skipped: t('Skipped', '已跳过')
  }
  return labels[status] ?? t('Awaiting Approval', '待审批')
}
export function Briefing({ close }: { close: () => void }) {
  const { data, profile, socialTick, busy } = state()
  const { active: brand, accounts, locale, trayMode } = data!
  const [report, update] = useState<Status>()
  const [ids, select] = useState<string[]>([])
  const [engine, pick] = useState(data?.automationBinding?.engine || profile)
  const [time, setTime] = useState('08:30')
  const [zone, setZone] = useState(Intl.DateTimeFormat().resolvedOptions().timeZone)
  const [daily, schedule] = useState(false)
  const [profiles, request] = useState(false)
  const [preview, show] = useState<PreviewProgress>()
  const ready = useEngineReady(engine)
  const [clock, tick] = useState(Date.now)
  const [failure, fail] = useState(false)
  const current = report?.run
  const running = current?.status === 'running' || current?.status === 'stopping'
  const active = current?.tasks.find((row) => row.status === 'reading')
  const available = accounts.filter((a) => accountAutomated(a) && !ids.includes(a.id))
  useEffect(() => {
    let live = true
    void Promise.all([call('playbooks.list', { brand }), call('briefing.status', { brand })])
      .then(([, result]) => {
        if (!live) return
        const cfg = result.config
        if (cfg) {
          pick(cfg.engine)
          select(cfg.accounts)
          request(cfg.profiles)
          schedule(!!cfg.time)
          setTime(cfg.time || '08:30')
          setZone(cfg.zone)
        }
        update(result)
      })
      .catch(() => fail(true))
    return () => {
      live = false
    }
  }, [brand])
  useEffect(() => {
    let live = true
    const refresh = () =>
      void call('briefing.status', { brand })
        .then((r) => {
          if (live) {
            tick(Date.now())
            update(r)
          }
        })
        .catch(() => fail(true))
    if (report) refresh()
    const timer = running || busy ? setInterval(refresh, 1000) : undefined
    return () => {
      live = false
      clearInterval(timer)
    }
  }, [brand, socialTick, running, busy])
  useEffect(() => {
    show(undefined)
    if (!active) return
    return window.social.on((evt) => {
      if (
        evt.type === 'account-sync-preview' &&
        evt.brand === brand &&
        evt.account === active.account &&
        evt.requestId === current?.id
      )
        show(evt.progress)
    })
  }, [brand, current?.id, active?.account, active?.step])
  const locked = busy || running
  const valid = report && ids.length > 0 && ready && (!daily || (time && trayMode))
  function submit(runNow: boolean) {
    void run(async () =>
      update(
        await call('briefing.configure', {
          brand,
          accounts: ids,
          engine,
          profiles,
          zone,
          time: runNow ? '' : time,
          runNow
        })
      )
    )
  }
  return (
    <Drawer
      title={t('Morning briefing', '早间简报')}
      close={close}
      actions={
        running ? (
          <button
            disabled={current.status === 'stopping'}
            onClick={() => void call('briefing.stop', { brand, id: current.id }).catch(() => fail(true))}
          >
            {t('Stop', '停止')}
          </button>
        ) : (
          <>
            <button
              disabled={locked}
              onClick={() =>
                void run(async () => {
                  const playbook = (await call('playbooks.list', { brand })).playbooks.find(
                    (p) => p.templateKey === 'morning-briefing'
                  )
                  if (!playbook) return
                  await call('playbooks.run', { brand, id: playbook.id })
                  close()
                })
              }
            >
              {t('Summarize saved data', '汇总已保存数据')}
            </button>
            {report?.config && (
              <button
                disabled={locked}
                onClick={() =>
                  void run(async () => {
                    await call('briefing.disable', { brand })
                    close()
                  })
                }
              >
                {t('Revoke', '撤销授权')}
              </button>
            )}
            <button className="primary" disabled={locked || !valid} onClick={() => submit(!daily)}>
              {daily ? t('Review daily reads…', '审核每日读取…') : t('Run once…', '运行一次…')}
            </button>
          </>
        )
      }
    >
      <div className="form">
        {failure && <p role="alert">{errorMessage('storage')}</p>}
        {!available.length && !ids.length && (
          <small>
            {t('Bind a supported account in Accounts first.', '请先在账号管理中绑定支持的账号。')}
          </small>
        )}
        {current && (
          <section className="opsStack" aria-live="polite">
            <div className="row">
              <strong>{routineLabel(current.status)}</strong>
              <small>
                {new Date(current.started).toLocaleString(locale)}{' '}
                {running && ' · ' + Math.max(0, Math.round((clock - current.started) / 1000)) + 's'}
              </small>
            </div>
            {current.tasks.map((row) => {
              const a = accounts.find((x) => x.id === row.account)
              return (
                <div key={row.account + row.step} className="opsRowCard">
                  <div className="opsRowBody">
                    {a ? <AccountName account={a} /> : t('Account unavailable', '账号不可用')}
                    <small>
                      {row.step === 'posts'
                        ? t('Post readings', '作品采集') + ' · ' + row.readings
                        : t('Profile', '主页')}{' '}
                      · {routineLabel(row.status)} {row.error && errorMessage(row.error as Code)}
                    </small>
                    {row.lastSuccess && (
                      <small>
                        {t('Last success', '上次成功')} ·{' '}
                        {new Date(row.lastSuccess).toLocaleString(locale)}
                      </small>
                    )}
                  </div>
                </div>
              )
            })}
            {preview && running && (
              <AccountPreview
                live={preview.stage === 'frame'}
                frame={preview.stage === 'frame' ? preview : undefined}
                unavailable={preview.stage === 'preview-unavailable'}
              />
            )}
            {current.canResume && (
              <button
                disabled={locked}
                onClick={() =>
                  void run(async () => update(await call('briefing.resume', { brand, id: current.id })))
                }
              >
                {t('Resume incomplete reads', '继续未完成的读取')}
              </button>
            )}
          </section>
        )}
        {!running && (
          <>
            <b>{t('Accounts', '账号')}</b>
            {ids.map((id) => {
              const a = accounts.find((x) => x.id === id)
              return (
                <div key={id} className="row">
                  {a ? <AccountName account={a} /> : t('Unavailable', '不可用')}
                  <span className="push" />
                  <button className="sm" onClick={() => select(ids.filter((x) => x !== id))}>
                    {t('Remove', '移除')}
                  </button>
                </div>
              )
            })}
            {available.length > 0 && ids.length < 12 && (
              <AccountCombobox
                accounts={available}
                value=""
                onChange={(id) => select([...ids, id])}
                ariaLabel={t('Add account', '添加账号')}
              />
            )}
            <label className="consent">
              <input type="checkbox" checked={profiles} onChange={(e) => request(e.target.checked)} />
              {t('Also refresh profiles confirmed in Account Center', '同时刷新账号中心已确认的主页')}
            </label>
            <EngineCombobox value={engine} onChange={pick} ariaLabel={t('Read engine', '采集引擎')} />
            <small>
              {t(
                'Up to 20 posts per account, engagement and visible comments. Local rules classify saved comments. 15 minutes per run. Engine fees may apply.',
                '每个账号最多读取 20 条作品及互动和可见评论。按本地规则分类评论，每次最多 15 分钟。引擎可能产生费用。'
              )}
            </small>
            <label className="consent">
              <input type="checkbox" checked={daily} onChange={(e) => schedule(e.target.checked)} />
              {t('Repeat daily with tray mode', '在托盘模式下每日运行')}
            </label>
            {daily && (
              <label>
                {zone}
                <input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
                {!trayMode && t('Enable tray mode in Settings first.', '请先在设置中启用托盘模式。')}
              </label>
            )}
            {!daily && report?.config?.time && (
              <small>{t('Running once replaces the daily schedule.', '运行一次将替换每日计划。')}</small>
            )}
          </>
        )}
      </div>
    </Drawer>
  )
}
