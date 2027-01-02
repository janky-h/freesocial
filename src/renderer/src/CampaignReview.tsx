import { useEffect, useRef, useState } from 'react'
import { Send } from 'lucide-react'
import { browserLabel, checkBrowser, useBrowserStatus } from './browser'
import {
  Field,
  Issues,
  MediaList,
  ModePicker,
  TimeInput,
  VariantAccount,
  fromLocalInput,
  issueText,
  toLocalInput,
  useEngineCheck,
  when,
  type Campaign,
  type Mode,
  type Variant
} from './campaignParts'
import { EngineCombobox } from './Combobox'
import { Drawer } from './Drawer'
import { DS } from './Identity'
import { accountAutomated } from './Social'
import { brand, call, get, go, notify, refresh, runBackground, state, t } from './state'

type Row = { selected: boolean; engine: string; mode: Mode; time: string }

export const reviewable = (v: Variant) => !v.manualOnly && !v.locked && v.compliance.passed

export function CampaignReview({
  campaign,
  defaultEngine,
  only,
  close
}: {
  campaign: Campaign
  defaultEngine: string
  only?: string
  close: () => void
}) {
  const data = state((s) => s.data)!
  const browser = useBrowserStatus()
  const engineReady = useEngineCheck()
  // The reviewed copy is frozen when the drawer opens. The runtime rejects it if it changed.
  const [frozen] = useState(() => campaign.variants.filter((v) => !v.manualOnly && !v.locked))
  const account = (v: Variant) => data.accounts.find((a) => a.id === v.accountId)
  const instance = (v: Variant) => browser?.instances.find((i) => i.id === account(v)?.instance)
  const bound = (v: Variant) => {
    const a = account(v)
    return !!a && accountAutomated(a)
  }
  const [rows, setRows] = useState<Record<string, Row>>(() =>
    Object.fromEntries(
      frozen.map((v) => {
        const mode: Mode = v.alreadyDrafted ? 'publish' : v.mode
        return [
          v.accountId,
          {
            selected: reviewable(v) && bound(v) && (only ? only === v.accountId : !v.alreadyDrafted),
            engine: v.engine || defaultEngine,
            mode,
            time: toLocalInput(v.scheduledAt)
          }
        ]
      })
    )
  )
  const [base, setBase] = useState('')
  const [stagger, setStagger] = useState(0)
  const [consent, setConsent] = useState('')
  const [sending, setSending] = useState(false)
  const left = useRef(false)

  const update = (id: string, patch: Partial<Row>) =>
    setRows((r) => ({ ...r, [id]: { ...r[id], ...patch } }))

  function blocker(v: Variant) {
    if (!v.compliance.passed)
      return issueText(
        v.compliance.issues.find((i) => i.severity === 'block')!,
        v.rules
      )
    if (!bound(v))
      return t('Connect this account to DSphere Browser first', '请先将此账号关联到 DSphere 浏览器')
    if (!instance(v))
      return t(
        `Its DSphere Browser is not connected (${browserLabel(browser)})`,
        `关联的 DSphere 浏览器未连接（${browserLabel(browser)}）`
      )
    return ''
  }
  function rowProblem(v: Variant) {
    const r = rows[v.accountId]
    if (!r.engine) return t('Choose a publishing engine', '请选择发布引擎')
    if (!engineReady(r.engine))
      return t('This engine is unavailable. Choose another.', '该引擎不可用，请更换。')
    if (r.mode === 'draft' && v.alreadyDrafted)
      return t('This copy is already saved as a platform draft', '这份文案已保存为平台草稿')
    const due = fromLocalInput(r.time)
    if (due !== null && due <= Date.now()) return t('Choose a time in the future', '请选择将来的时间')
    return ''
  }

  const candidates = frozen.filter((v) => !blocker(v))
  const excluded = frozen.filter((v) => blocker(v))
  const chosen = candidates.filter((v) => rows[v.accountId].selected)
  const targets = chosen.map((v) => {
    const r = rows[v.accountId]
    return {
      accountId: v.accountId,
      fingerprint: v.fingerprint,
      engine: r.engine,
      instance: account(v)!.instance!,
      mode: r.mode,
      due: fromLocalInput(r.time)
    }
  })
  const signature = JSON.stringify(targets)
  const permitted = consent === signature
  useEffect(() => {
    if (consent && consent !== signature) setConsent('')
  }, [consent, signature])
  const changed = chosen.some(
    (v) => campaign.variants.find((x) => x.id === v.id)?.fingerprint !== v.fingerprint
  )
  const ready = chosen.length > 0 && !changed && chosen.every((v) => !rowProblem(v))

  const leave = () => {
    if (left.current) return
    left.current = true
    close()
    go('queue')
  }
  useEffect(() => {
    if (!sending) return
    const recorded = chosen.some((v) => {
      const now = campaign.variants.find((x) => x.id === v.id)
      return now && now.lastDeliveryId !== v.lastDeliveryId
    })
    if (recorded) leave()
  }, [campaign, sending])

  function applySchedule() {
    const start = fromLocalInput(base)
    setRows((prev) => {
      const next = { ...prev }
      chosen.forEach((v, i) => {
        const offset = i * stagger * 60_000
        const at = start !== null ? start + offset : offset ? Date.now() + offset + 30_000 : null
        next[v.accountId] = { ...prev[v.accountId], time: toLocalInput(at) }
      })
      return next
    })
  }

  function submit() {
    const active = brand()
    setSending(true)
    void runBackground(async () => {
      try {
        const { jobs } = await call('campaign.approve', {
          brand: active,
          campaignId: campaign.id,
          audience: 'public',
          permitted: true,
          targets
        })
        await refresh()
        if (get().data?.active !== active) return
        leave()
        const ok = jobs.filter((j) => ['verified', 'drafted', 'scheduled'].includes(j.state)).length
        notify(
          t(
            `${ok} of ${jobs.length} posts completed or scheduled.`,
            `${jobs.length} 条内容中有 ${ok} 条已完成或已计划。`
          ) +
            (ok < jobs.length
              ? t(' Check Publish Queue for the rest.', '其余请在发布队列中查看。')
              : ''),
          ok < jobs.length
        )
      } catch (e) {
        setSending(false)
        setConsent('')
        await refresh().catch(() => {})
        throw e
      }
    })
  }

  const allDrafts = targets.length > 0 && targets.every((x) => x.mode === 'draft')
  const allLater = targets.length > 0 && targets.every((x) => x.due !== null)
  const n = targets.length

  return (
    <Drawer
      size="wide"
      title={t('Review and approve', '审核并批准')}
      close={close}
      dismissDisabled={sending}
      focus=".drawerTitle button"
      actions={
        <button
          type="button"
          className="primary"
          disabled={!ready || !permitted || sending}
          onClick={submit}
        >
          <Send />
          {allDrafts
            ? t(`Approve ${n} platform draft${n === 1 ? '' : 's'}…`, `批准 ${n} 条平台草稿…`)
            : allLater
              ? t(`Schedule ${n} post${n === 1 ? '' : 's'}…`, `定时发布 ${n} 条…`)
              : t(`Publish ${n} post${n === 1 ? '' : 's'}…`, `发布 ${n} 条…`)}
        </button>
      }
    >
      <div className="form queueComposer" inert={sending}>
        <small className="row">
          <DS />
          <span>
            {t(
              'Each selected engine posts exactly what is shown here through DSphere Browser.',
              '所选引擎将通过 DSphere 浏览器原样发布下方内容。'
            )}
          </span>
        </small>
        {changed && !sending && (
          <strong className="alert" role="alert">
            {t(
              'This campaign changed. Close and reopen the review.',
              '企划内容已变更，请关闭后重新审核。'
            )}
          </strong>
        )}

        {candidates.length > 1 && (
          <section className="formSection">
            <h3>{t('Set timing for all selected', '统一设置所选内容的时间')}</h3>
            <div className="row campWrap">
              <TimeInput value={base} onChange={setBase} label={t('Start time', '开始时间')} />
              <label className="campInline">
                {t('Minutes between posts', '间隔分钟')}
                <input
                  type="number"
                  min={0}
                  max={1440}
                  value={stagger}
                  onChange={(e) =>
                    setStagger(Math.min(1440, Math.max(0, Math.floor(Number(e.target.value) || 0))))
                  }
                />
              </label>
              <button type="button" className="sm" disabled={!chosen.length} onClick={applySchedule}>
                {t('Apply', '应用')}
              </button>
            </div>
          </section>
        )}

        {candidates.map((v) => {
          const r = rows[v.accountId]
          const problem = r.selected ? rowProblem(v) : ''
          const due = fromLocalInput(r.time)
          return (
            <section key={v.id} className={'opsVariantCard campReview' + (r.selected ? '' : ' off')}>
              <div className="row campWrap">
                <label className="consent">
                  <input
                    type="checkbox"
                    checked={r.selected}
                    aria-label={t(`Include ${v.accountLabel}`, `包含 ${v.accountLabel}`)}
                    onChange={(e) => update(v.accountId, { selected: e.target.checked })}
                  />
                  <VariantAccount v={v} />
                </label>
                <span className="push" />
                <small className="identity">
                  <DS />
                  {instance(v)?.name}
                </small>
              </div>
              {r.selected && (
                <>
                  {v.title && <strong>{v.title}</strong>}
                  <p className="campCopy scroll">{v.body}</p>
                  <MediaList ids={v.assetIds} />
                  <Issues issues={v.compliance.issues} rules={v.rules} />
                  {v.alreadyDrafted && (
                    <div className="opsLintBar warn">
                      {t(
                        'This copy is already in the platform draft box. Publishing here creates a separate post.',
                        '这份文案已存入平台草稿箱。在此发布会另外生成一条新内容。'
                      )}
                    </div>
                  )}
                  <ModePicker
                    value={r.mode}
                    draft={v.rules.draft}
                    onChange={(mode) => update(v.accountId, { mode })}
                  />
                  <div className="campPair">
                    <Field label={t('Publishing engine', '发布引擎')}>
                      <EngineCombobox
                        value={r.engine}
                        ariaLabel={t(`Engine for ${v.accountLabel}`, `${v.accountLabel} 的发布引擎`)}
                        onChange={(engine) => update(v.accountId, { engine })}
                      />
                    </Field>
                    <Field
                      label={t('Time', '时间')}
                      hint={<small>{due ? when(due) : t('Now', '立即')}</small>}
                    >
                      <TimeInput
                        value={r.time}
                        label={t(`Time for ${v.accountLabel}`, `${v.accountLabel} 的发布时间`)}
                        onChange={(time) => update(v.accountId, { time })}
                      />
                    </Field>
                  </div>
                  {problem && (
                    <div className="opsLintBar danger" role="alert">
                      {problem}
                    </div>
                  )}
                </>
              )}
            </section>
          )
        })}

        {excluded.length > 0 && (
          <section className="formSection">
            <div className="row">
              <h3>{t('Not ready', '暂不可发布')}</h3>
              <span className="push" />
              {excluded.some((v) => v.compliance.passed && bound(v)) && (
                <button type="button" className="sm ghost" onClick={() => void checkBrowser()}>
                  {t('Check browser again', '重新检测浏览器')}
                </button>
              )}
            </div>
            {excluded.map((v) => (
              <div key={v.id} className="row campWrap">
                <VariantAccount v={v} />
                <small>{blocker(v)}</small>
              </div>
            ))}
          </section>
        )}

        {candidates.length > 0 && (
          <label className="consent">
            <input
              type="checkbox"
              name="campaignConsent"
              checked={permitted}
              disabled={!ready}
              onChange={(e) => setConsent(e.target.checked ? signature : '')}
            />
            {t(
              'I have permission to automate the selected accounts and destinations through DSphere Browser.',
              '我已获准通过 DSphere 浏览器对所选账号和平台执行自动化操作。'
            )}
          </label>
        )}
      </div>
    </Drawer>
  )
}
