import { useEffect, useState } from 'react'
import { Clock3, LoaderCircle } from 'lucide-react'
import type { Output } from '../../shared/api'
import type { Account } from '../../shared/types'
import { syncIntervals } from '../../shared/accountCenter'
import { AccountName, DS } from './Identity'
import { Drawer } from './Drawer'
import { call, notify, run, state, t } from './state'

type Schedule = Output<'account.syncSchedule'>

function period(minutes: number) {
  if (!minutes) return t('Off', '关闭')
  if (minutes === 1440) return t('Daily', '每天')
  if (minutes === 60) return t('Hourly', '每小时')
  if (minutes < 60) return t(`Every ${minutes} minutes`, `每 ${minutes} 分钟`)
  return t(`Every ${minutes / 60} hours`, `每 ${minutes / 60} 小时`)
}
function issue(error: string) {
  if (error === 'stale' || error === 'mismatch')
    return t(
      'Check the signed-in profile and save the schedule again.',
      '请核对登录身份并重新保存同步计划。'
    )
  if (['denied', 'unsupported'].includes(error))
    return t(
      'Check account access in DSphere and save the schedule again.',
      '请在 DSphere 中检查账号权限并重新保存同步计划。'
    )
  if (['signed-out', 'unchecked', 'needs-auth'].includes(error))
    return t(
      'Check sign-in in DSphere. FreeSocial will try again next time.',
      '请检查 DSphere 登录状态。下次同步时将重试。'
    )
  return t(
    'The last sync did not finish. FreeSocial will retry at the next interval.',
    '上次同步未完成，将在下个周期重试。'
  )
}

export function AccountSchedule({
  account,
  reference,
  profile,
  syncNow
}: {
  account: Account
  reference: string | null
  profile: boolean
  syncNow: () => void
}) {
  const { active: brand, locale } = state((s) => s.data!)
  const tick = state((s) => s.socialTick)
  const { id, instance, workId } = account
  const [schedule, setSchedule] = useState<Schedule>()
  const [editing, setEditing] = useState<{
    minutes: (typeof syncIntervals)[number]
    revision: string | null
    reference: string | null
  } | null>(null)
  const running = state((s) =>
    s.activeJobs.find(
      (j) => j.brand === brand && j.account === id && j.id === 'account-auto:' + schedule?.revision
    )
  )
  useEffect(() => {
    let live = true
    call('account.syncSchedule', { brand, id })
      .then((value) => {
        if (live) setSchedule(value)
      })
      .catch(() => {
        if (live) notify(t('Could not load the sync schedule.', '无法读取同步计划。'), true)
      })
    return () => {
      live = false
    }
  }, [brand, id, tick])
  const format = (time: number) =>
    new Date(time).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' })
  if (schedule === undefined || (!instance && !schedule)) return null
  const needsReview = profile && !reference
  const cannotEnable = !instance || !!account.pending || needsReview
  const changed =
    editing &&
    (editing.revision !== (schedule?.revision ?? null) ||
      (editing.minutes > 0 && editing.reference !== reference))
  function save() {
    if (!editing || changed) return
    void run(async () => {
      const value = await call('account.setSyncSchedule', {
        brand,
        id,
        instance: instance ?? null,
        workId: workId ?? null,
        ...editing
      })
      setSchedule(value)
      setEditing(null)
    })
  }
  return (
    <section className="centerPanel">
      <div className="row centerHeader">
        <div className="push">
          <h2 className="row">
            <Clock3 />
            {t('Auto-sync', '自动同步')}
          </h2>
          <small>
            {period(schedule?.minutes ?? 0)}
            {running ? (
              <>
                {' '}
                · <LoaderCircle className="spin" /> {running.step || t('Syncing…', '正在同步…')}
              </>
            ) : (
              schedule &&
              (schedule.due
                ? ' · ' + t('Next run', '下次同步') + ' ' + format(schedule.due)
                : ' · ' + t('Paused', '已暂停'))
            )}
          </small>
        </div>
        <button
          className="sm"
          onClick={() =>
            setEditing({
              minutes: schedule?.minutes ?? 30,
              revision: schedule?.revision ?? null,
              reference
            })
          }
        >
          {schedule ? t('Edit schedule', '编辑计划') : t('Set schedule', '设置计划')}
        </button>
      </div>
      {schedule?.lastAttempt && (
        <small className="centerNote">
          {t('Last attempt', '上次尝试')} · {format(schedule.lastAttempt)}
          {schedule.error && !running && <> · {issue(schedule.error)}</>}
        </small>
      )}
      {editing && (
        <Drawer
          title={t('Auto-sync', '自动同步')}
          close={() => setEditing(null)}
          actions={
            needsReview && editing.minutes && instance && !account.pending ? (
              <button
                className="primary"
                onClick={() => {
                  setEditing(null)
                  syncNow()
                }}
              >
                {t('Sync profile', '同步资料')}
              </button>
            ) : (
              <button
                className="primary"
                disabled={
                  !!changed || (editing.minutes > 0 && cannotEnable) || (!editing.minutes && !schedule)
                }
                onClick={save}
              >
                {editing.minutes
                  ? t('Save schedule', '保存计划')
                  : t('Turn off auto-sync', '关闭自动同步')}
              </button>
            )
          }
        >
          <div className="row">
            <AccountName account={account} />
            <span className="push" />
            <DS /> {t('DSphere Browser', 'DSphere 浏览器')}
          </div>
          <label className="syncInterval">
            {t('Sync frequency', '同步频率')}
            <select
              value={editing.minutes}
              onChange={(e) =>
                setEditing({ ...editing, minutes: syncIntervals[e.target.selectedIndex] })
              }
            >
              {syncIntervals.map((n) => (
                <option key={n} value={n}>
                  {period(n)}
                </option>
              ))}
            </select>
          </label>
          {editing.minutes > 0 && (
            <>
              <p>
                {profile
                  ? t(
                      'FreeSocial will read the profile in DSphere and save matching updates automatically. A different profile pauses the schedule.',
                      'FreeSocial 会通过 DSphere 读取资料并自动保存身份匹配的更新。如主页身份不符，将暂停计划。'
                    )
                  : t(
                      'This address supports sign-in checks only. Profile statistics will not be collected.',
                      '此网址仅支持核验登录状态，无法采集账号统计。'
                    )}
              </p>
              <small>
                {t(
                  'Keep FreeSocial running, including in the tray. The first sync runs one interval after saving.',
                  '请保持 FreeSocial 运行，可最小化到托盘。保存后将在一个周期后首次同步。'
                )}
              </small>
            </>
          )}
          {changed ? (
            <p role="alert">
              {t(
                'The schedule or profile changed. Reopen this drawer.',
                '计划或账号资料已更改，请重新打开此面板。'
              )}
            </p>
          ) : (
            editing.minutes > 0 &&
            cannotEnable && (
              <div className="openingResult attention" role="status">
                {needsReview
                  ? t(
                      'Use Sync profile and save the reviewed profile first.',
                      '请先使用“同步资料”核对并保存账号资料。'
                    )
                  : t('Finish binding the account before scheduling.', '请先完成账号绑定。')}
              </div>
            )
          )}
        </Drawer>
      )}
    </section>
  )
}
