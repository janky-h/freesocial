import { useEffect, useState } from 'react'
import type { Account } from '../../shared/types'
import type { Output } from '../../shared/api'
import { AccountCombobox, EngineCombobox } from './Combobox'
import { Drawer } from './Drawer'
import { Identity, useEngineReady, accountAutomated } from './Social'
import { call, state, t, run, errorMessage } from './state'

export function Checkpoints({
  accounts,
  initial,
  close
}: {
  accounts: Account[]
  initial?: string
  close: () => void
}) {
  const { data, profile, busy } = state()
  const brand = data!.active
  const [id, select] = useState(initial || '')
  const [engine, pick] = useState(data?.automationBinding?.engine || profile)
  const [grants, update] = useState<Output<'checkpoints.list'>>()
  const [failed, fail] = useState(false)
  const account = accounts.find((a) => a.id === id)
  const grant = grants?.find((g) => g.account === id)
  useEffect(() => {
    if (grant) pick(grant.engine)
  }, [grant?.account, grant?.engine])
  const ready = useEngineReady(engine)
  useEffect(() => {
    let active = true
    void call('checkpoints.list', { brand })
      .then((list) => {
        if (active) update(list)
      })
      .catch(() => {
        if (active) fail(true)
      })
    return () => {
      active = false
    }
  }, [brand])
  function change(enable: boolean) {
    void run(async () => {
      if (enable) {
        if (!account?.instance || !ready) return
        await call('checkpoints.enable', {
          brand,
          id,
          instance: account.instance,
          workId: account.workId ?? null,
          engine,
          permitted: true
        })
      } else await call('checkpoints.disable', { brand, id })
      close()
    })
  }
  return (
    <Drawer
      title={t('Post checkpoints', '作品定时采集')}
      close={close}
      actions={
        <>
          {grant && (
            <button disabled={busy} onClick={() => change(false)}>
              {t('Disable', '停用')}
            </button>
          )}
          <button
            className="primary"
            disabled={busy || !grants || !ready || !account || !accountAutomated(account)}
            onClick={() => change(true)}
          >
            {grant ? t('Review changes…', '确认更改…') : t('Review and enable…', '确认并启用…')}
          </button>
        </>
      }
    >
      <div className="form">
        <b>{t('Account', '账号')}</b>
        <AccountCombobox
          accounts={accounts}
          value={id}
          onChange={select}
          ariaLabel={t('Account', '账号')}
        />
        {failed && <p role="alert">{errorMessage('storage')}</p>}
        {grant ? (
          <div className="row">
            <Identity id={grant.engine} />
            <small>
              {grant.paused
                ? t('Paused · review to resume', '已暂停 · 确认后恢复')
                : t('Enabled', '已启用')}{' '}
              · {grant.remaining} {t('pending', '待采集')}
            </small>
          </div>
        ) : (
          <small>{t('Off by default', '默认关闭')}</small>
        )}
        <b>{t('Read engine', '采集引擎')}</b>
        <EngineCombobox value={engine} onChange={pick} ariaLabel={t('Read engine', '采集引擎')} />
        <p>
          {t(
            'Read engagement and visible comments in DSphere Browser after FreeSocial verifies each publication. This includes future posts until you disable it. Engine fees may apply.',
            'FreeSocial 核实发布后，使用 DSphere 浏览器读取作品互动和可见评论。包含后续作品，直到停用。引擎可能产生费用。'
          )}
        </p>
        <div className="opsGrid4">
          {['+2h', '+24h', '+72h', '+7d'].map((v) => (
            <strong key={v}>{v}</strong>
          ))}
        </div>
        <small>
          {t(
            'Keep FreeSocial open or running in the tray. Missed windows stay empty. See results in Analytics.',
            '请保持应用打开或在托盘运行。错过的时间段保持为空。在数据分析中查看结果。'
          )}
        </small>
      </div>
    </Drawer>
  )
}
