import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  List,
  Plus,
  RefreshCw,
  Radar,
  Trash2
} from 'lucide-react'
import type { Output } from '../../shared/api'
import { AccountName } from './Identity'
import { AccountCombobox } from './Combobox'
import { ConfirmDialog } from './ConfirmDialog'
import { Drawer } from './Drawer'
import { brand, call, changeBrand, notify, run, state, t } from './state'
import './scheduleCalendar.css'

type Schedule = Output<'social.scheduleAll'>
type Delivery = Schedule['deliveries'][number]
type Entry =
  | (Delivery & { type: 'post' })
  | (Schedule['watches'][number] & { type: 'watch' })
  | (Schedule['syncs'][number] & { type: 'sync' })

// Build dates in local civil time. A day can span 23 or 25 hours.
function dateOf(value: Date, offset = 0) {
  return new Date(value.getFullYear(), value.getMonth(), value.getDate() + offset, 12)
}
function moveMonth(value: Date, offset: number) {
  const year = value.getFullYear(),
    month = value.getMonth() + offset
  const last = new Date(year, month + 1, 0).getDate()
  return new Date(year, month, Math.min(value.getDate(), last), 12)
}
function byDay(schedule: Schedule) {
  const entries: Entry[] = [
    ...schedule.deliveries.map((d) => ({ ...d, type: 'post' as const })),
    ...schedule.watches.map((w) => ({ ...w, type: 'watch' as const })),
    ...schedule.syncs.map((s) => ({ ...s, type: 'sync' as const }))
  ]
  const days = new Map<number, Entry[]>()
  for (const item of entries) {
    if (item.due === null) continue
    const key = dateOf(new Date(item.due)).getTime()
    const rows = days.get(key) ?? []
    rows.push(item)
    days.set(key, rows)
  }
  for (const rows of days.values()) rows.sort((a, b) => a.due! - b.due!)
  return { days, entries }
}
function accountOf(entry: Delivery | Entry) {
  return { id: entry.account, platform: entry.platform, label: entry.accountLabel, handle: entry.handle }
}
function eventName(item: Entry) {
  if (item.type === 'sync') return t('Account sync', '账号同步')
  if (item.type === 'watch')
    return {
      post: t('Post monitor', '作品监测'),
      trend: t('Trend monitor', '趋势监测'),
      account: t('Account monitor', '账号监测')
    }[item.kind]
  return (
    item.title ||
    (item.mode === 'draft' ? t('Platform draft', '平台草稿') : t('Scheduled post', '定时发布'))
  )
}
function deliveryState(value: string) {
  switch (value) {
    case 'scheduled':
      return t('Scheduled', '已计划')
    case 'preparing':
      return t('Preparing', '准备中')
    case 'needs_user':
      return t('Sign-in required', '需要登录验证')
    default:
      return t('Unconfirmed', '结果待核实')
  }
}
function initialDay(schedule: Schedule) {
  const now = Date.now()
  const next = schedule.deliveries.find((d) => d.state === 'scheduled' && d.due >= now)
  const overdue = schedule.deliveries.findLast((d) => d.state === 'scheduled')
  return dateOf(new Date(next?.due ?? overdue?.due ?? now))
}

export function ScheduleCalendar({
  schedule,
  reload
}: {
  schedule: Schedule
  reload: () => Promise<void>
}) {
  const { locale, active, accounts } = state((s) => s.data!)
  const [calendar, setCalendar] = useState(true)
  const [selected, select] = useState(() => initialDay(schedule))
  const [cancel, setCancel] = useState<Delivery | null>(null)
  const [slotsOpen, setSlotsOpen] = useState(false)
  const [slots, setSlots] = useState<Output<'schedule.slotsList'>>([])
  const [slotAccount, setSlotAccount] = useState('')
  const [slotDay, setSlotDay] = useState(1)
  const [slotTime, setSlotTime] = useState('19:30')

  async function loadSlots() {
    const res = await call('schedule.slotsList', { brand: brand() }).catch(() => [])
    setSlots(res)
  }
  useEffect(() => {
    if (slotsOpen) void loadSlots()
  }, [slotsOpen, active])
  const grid = useRef<HTMLDivElement>(null)
  const { days, entries } = useMemo(() => byDay(schedule), [schedule])
  const first = new Date(selected.getFullYear(), selected.getMonth(), 1, 12)
  const leading = (first.getDay() + (locale === 'zh-CN' ? 6 : 0)) % 7
  const length = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()
  const dates = Array.from({ length: Math.ceil((leading + length) / 7) * 7 }, (_, i) =>
    dateOf(first, i - leading)
  )
  const today = dateOf(new Date()).getTime()
  const month = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(first)
  const full = new Intl.DateTimeFormat(locale, { dateStyle: 'full' })
  const clock = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  const stamp = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' })
  const weekdays = new Intl.DateTimeFormat(locale, { weekday: 'short' })

  function navigate(e: KeyboardEvent<HTMLDivElement>) {
    const distance: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }
    if (e.key === 'PageUp' || e.key === 'PageDown')
      select(moveMonth(selected, e.key === 'PageUp' ? -1 : 1))
    else if (Object.hasOwn(distance, e.key)) select(dateOf(selected, distance[e.key]))
    else return
    e.preventDefault()
    requestAnimationFrame(() =>
      grid.current?.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus()
    )
  }
  function confirmCancel(item: Delivery) {
    setCancel(null)
    void run(async () => {
      try {
        await call('delivery.cancel', {
          brand: item.brand,
          id: item.id,
          scheduled: { account: item.account, due: item.due }
        })
      } catch (error) {
        if (!(error instanceof Error) || error.message !== 'stale') throw error
        await reload()
        notify(
          t(
            'The job changed and could not be canceled. Check its current status.',
            '任务状态已变更，无法取消。请核对当前状态。'
          ),
          true
        )
        return
      }
      await reload()
      notify(t('Schedule canceled. The original content was kept.', '已取消计划，原内容仍保留。'))
    })
  }
  function agenda(title: string, rows: Entry[], empty: string) {
    return (
      <section className="scheduleAgenda">
        <div className="sectionHeader">
          <h3>
            {title} · {rows.length}
          </h3>
          {calendar && (
            <div className="scheduleLegend">
              <small>{t('Posts', '发布')}</small>
              <small>{t('Monitors', '监测')}</small>
              <small>{t('Account sync', '账号同步')}</small>
            </div>
          )}
        </div>
        {rows.length ? (
          <div className="listCard">
            {rows.map((item) => {
              const name = eventName(item)
              const minutes =
                item.type === 'sync' ? item.minutes : item.type === 'watch' ? item.interval * 60 : 0
              return (
                <div key={item.type + item.id} className="listItem scheduleEntry">
                  <div className="scheduleSubject">
                    <b title={name}>{name}</b>
                    <small className="row">
                      <AccountName account={accountOf(item)} />
                      <span>{item.brandName}</span>
                    </small>
                  </div>
                  <time>{item.due !== null ? (calendar ? clock : stamp).format(item.due) : '—'}</time>
                  {item.type === 'post' ? (
                    <>
                      <small>{item.mode === 'draft' ? t('Draft', '草稿') : t('Public', '公开')}</small>
                      <span className={'pill ' + (item.state === 'scheduled' ? 'muted' : 'warn')}>
                        {deliveryState(item.state)}
                      </span>
                      {item.state === 'scheduled' &&
                        (item.brand === active ? (
                          <button className="sm scheduleCancel" onClick={() => setCancel(item)}>
                            {t('Cancel schedule', '取消计划')}
                          </button>
                        ) : (
                          <button
                            className="sm"
                            onClick={() => void changeBrand(item.brand, undefined, 'schedule')}
                          >
                            {t('Switch workspace', '切换工作区')}
                          </button>
                        ))}
                    </>
                  ) : (
                    <span className="pill muted">
                      {item.type === 'sync' ? <RefreshCw /> : <Radar />}
                      {minutes % 60 === 0
                        ? t(`Every ${minutes / 60}h`, `每 ${minutes / 60} 小时`)
                        : t(`Every ${minutes} min`, `每 ${minutes} 分钟`)}
                    </span>
                  )}
                </div>
              )
            })}
          </div>
        ) : (
          <div className="scheduleEmpty">{empty}</div>
        )}
      </section>
    )
  }
  return (
    <>
      <div className="row calendarToolbar">
        {calendar ? (
          <>
            <button
              className="sm"
              aria-label={t('Previous month', '上个月')}
              onClick={() => select(moveMonth(selected, -1))}
            >
              <ChevronLeft />
            </button>
            <h2 aria-live="polite">{month}</h2>
            <button
              className="sm"
              aria-label={t('Next month', '下个月')}
              onClick={() => select(moveMonth(selected, 1))}
            >
              <ChevronRight />
            </button>
            <button className="sm" onClick={() => select(new Date(today))}>
              {t('Today', '今天')}
            </button>
          </>
        ) : (
          <h2>{t('All workspaces', '全部工作区')}</h2>
        )}
        <span className="push" />
        <button type="button" className="sm" onClick={() => setSlotsOpen(true)}>
          <Clock />
          {t('Posting slots', '固定档期')}
        </button>
        <div className="segmented" role="group" aria-label={t('Schedule view', '计划视图')}>
          <button aria-pressed={calendar} onClick={() => setCalendar(true)}>
            <CalendarDays />
            {t('Calendar', '日历')}
          </button>
          <button aria-pressed={!calendar} onClick={() => setCalendar(false)}>
            <List />
            {t('List', '列表')}
          </button>
        </div>
      </div>
      {calendar ? (
        <>
          <div className="scheduleMonth" ref={grid} role="group" aria-label={month} onKeyDown={navigate}>
            {dates.slice(0, 7).map((d) => (
              <div className="scheduleWeekday" key={d.getDay()}>
                {weekdays.format(d)}
              </div>
            ))}
            {dates.map((d) => {
              const day = d.getTime(),
                rows = days.get(day) ?? [],
                current = selected.getTime() === day
              const firstItem = rows.find((item) => item.type === 'post') ?? rows[0]
              const summary = rows
                .map((item) => clock.format(item.due!) + ' ' + eventName(item) + ' · ' + item.brandName)
                .join('\n')
              return (
                <button
                  key={day}
                  className={'scheduleDay' + (d.getMonth() !== selected.getMonth() ? ' outside' : '')}
                  aria-current={day === today ? 'date' : undefined}
                  aria-pressed={current}
                  tabIndex={current ? 0 : -1}
                  aria-label={full.format(d) + (rows.length ? ' · ' + summary : '')}
                  title={summary || full.format(d)}
                  onClick={() => select(d)}
                >
                  <span className="dayTop">
                    <span>{d.getDate()}</span>
                    {rows.length > 1 && <small>+{rows.length - 1}</small>}
                  </span>
                  {firstItem && (
                    <span className={'dayEvent ' + firstItem.type}>
                      <time>{clock.format(firstItem.due!)}</time>
                      <AccountName account={accountOf(firstItem)} />
                    </span>
                  )}
                </button>
              )
            })}
          </div>
          {agenda(
            full.format(selected),
            days.get(selected.getTime()) ?? [],
            t('Nothing scheduled for this day.', '当天没有安排。')
          )}
        </>
      ) : (
        <>
          {agenda(
            t('Scheduled & pending deliveries', '待执行发布任务'),
            entries.filter((i) => i.type === 'post'),
            t('No scheduled deliveries.', '暂无定时发布任务。')
          )}
          {agenda(
            t('Recurring monitors', '定时监测任务'),
            entries.filter((i) => i.type === 'watch'),
            t('No recurring monitors enabled.', '暂无开启定时的监测项。')
          )}
          {agenda(
            t('Account syncs', '账号同步'),
            entries.filter((i) => i.type === 'sync'),
            t('No automatic syncs enabled.', '暂无自动同步计划。')
          )}
        </>
      )}
      {cancel && (
        <ConfirmDialog
          title={t('Cancel this schedule?', '取消此计划？')}
          message={t(
            'Only this delivery will be canceled. The original content will be kept.',
            '仅取消本次任务，原内容将保留。'
          )}
          targets={[
            {
              label: cancel.accountLabel,
              platform: cancel.platform,
              badge: cancel.brandName,
              meta: cancel.mode === 'draft' ? t('Draft', '草稿') : t('Public', '公开')
            }
          ]}
          details={[
            { label: t('Post', '内容'), value: cancel.title || t('Untitled', '无标题') },
            { label: t('Scheduled time', '计划时间'), value: stamp.format(cancel.due) }
          ]}
          cancelLabel={t('Keep scheduled', '保留计划')}
          confirmLabel={t('Cancel schedule', '取消计划')}
          close={() => setCancel(null)}
          onConfirm={() => confirmCancel(cancel)}
        />
      )}
      {slotsOpen && (
        <Drawer
          title={t('Recurring Posting Slots', '账号固定发布档期')}
          close={() => setSlotsOpen(false)}
        >
          <div className="opsStack" style={{ gap: 12 }}>
            <small>
              {t(
                'Define weekly target slots per account. Campaigns can auto-suggest the next open slot while still requiring explicit approval.',
                '为各账号配置每周固定发布档期。内容企划可自动推荐下一个空闲档期，正式排期仍需人工批准。'
              )}
            </small>
            <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
              <AccountCombobox
                accounts={accounts}
                value={slotAccount || accounts[0]?.id || ''}
                onChange={setSlotAccount}
                ariaLabel={t('Select account for posting slot', '选择发布档期账号')}
              />
              <select value={slotDay} onChange={(e) => setSlotDay(Number(e.target.value))}>
                {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d, i) => (
                  <option key={d} value={i}>
                    {d}
                  </option>
                ))}
              </select>
              <input type="time" value={slotTime} onChange={(e) => setSlotTime(e.target.value)} />
              <button
                type="button"
                className="primary sm"
                disabled={!accounts.length}
                onClick={() =>
                  run(async () => {
                    await call('schedule.slotsSave', {
                      brand: brand(),
                      accountId: slotAccount || accounts[0].id,
                      weekday: slotDay,
                      timeHhmm: slotTime
                    })
                    await loadSlots()
                    notify(t('Posting slot added', '已添加发布档期'))
                  })
                }
              >
                <Plus />
                {t('Add slot', '添加档期')}
              </button>
            </div>
            <div className="opsStack">
              {slots.map((sl) => (
                <div key={sl.id} className="opsRowCard">
                  <AccountName
                    account={{
                      id: sl.accountId,
                      platform: sl.platform,
                      label: sl.accountLabel,
                      handle: ''
                    }}
                  />
                  <span className="opsPill info">
                    {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][sl.weekday]} {sl.timeHhmm}
                  </span>
                  <span className="push" />
                  <button
                    type="button"
                    className="bare sm"
                    aria-label={t('Delete slot', '删除档期')}
                    onClick={() =>
                      run(async () => {
                        await call('schedule.slotsDelete', { brand: brand(), id: sl.id })
                        await loadSlots()
                      })
                    }
                  >
                    <Trash2 />
                  </button>
                </div>
              ))}
              {!slots.length && (
                <small>{t('No posting slots configured yet.', '暂未配置固定档期。')}</small>
              )}
            </div>
          </div>
        </Drawer>
      )}
    </>
  )
}
