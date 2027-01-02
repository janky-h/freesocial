import { useEffect, useState, type ReactNode } from 'react'
import { ArrowLeft, Copy, Pencil, RefreshCw } from 'lucide-react'
import type { Output } from '../../shared/api'
import type { Account } from '../../shared/types'
import { centerPreset } from '../../shared/accountCenter'
import { platforms } from '../../shared/catalog'
import { AccountSchedule } from './AccountSchedule'
import { useAccountSync } from './AccountSync'
import { AccountName } from './Identity'
import { call, notify, run, state, t } from './state'

type Sample = Output<'account.profileRefresh'>
function publicIdLabel(platform: string) {
  if (platform === 'douyin') return t('Douyin ID', '抖音号')
  if (platform === 'weixin-official') return t('Weixin ID', '公众号 ID')
  if (platform === 'xiaohongshu') return t('RedNote ID', '小红书号')
  return t('Public ID', '公开 ID')
}
export function profileMeasures() {
  return [
    ['followers', t('Followers', '粉丝')],
    ['following', t('Following', '关注')],
    ['likes', t('Likes received', '获赞')],
    ['posts', t('Posts', '作品')]
  ] as const
}
export function profileMetrics(details?: Sample['details']) {
  return profileMeasures().map(([key, label]) => [label, details?.[key]] as const)
}
function Profile({ account, sample }: { account: Account; sample: Sample | null }) {
  const locale = state((s) => s.data!.locale)
  const details = sample?.details
  const totals = profileMetrics(details)
  return (
    <div className="profileSummary">
      <dl className="profileTotals">
        {totals.map(([key, value]) => (
          <div key={key}>
            <dt>{key}</dt>
            <dd>{value ?? '—'}</dd>
          </div>
        ))}
      </dl>
      {sample && (
        <dl className="profileFields">
          {details?.name && (
            <div>
              <dt>{t('Profile name', '主页昵称')}</dt>
              <dd>
                <AccountName account={{ ...account, label: details.name }} />
              </dd>
            </div>
          )}
          <div>
            <dt>{publicIdLabel(account.platform)}</dt>
            <dd>
              <AccountName account={{ ...account, label: sample.details.publicId }} />
            </dd>
          </div>
          <div>
            <dt>{t('Last read', '读取时间')}</dt>
            <dd>{new Date(sample.observedAt).toLocaleString(locale)}</dd>
          </div>
        </dl>
      )}
    </div>
  )
}

export function AccountCenter({
  account,
  back,
  edit,
  session,
  open
}: {
  account: Account
  back: () => void
  edit: () => void
  session: ReactNode
  open: ReactNode
}) {
  const { active: brand, locale } = state((s) => s.data!)
  const { id, platform, instance, workId } = account
  const entry = platforms.find((p) => p.id === platform)!
  const preset = centerPreset(platform)
  const address = account.centerUrl || preset || entry.home
  const readable = !!preset && address === preset
  const [saved, setSaved] = useState<Sample | null>(null)
  const { start: syncAccount, panel } = useAccountSync(account, readable, setSaved, (sample) => (
    <Profile account={account} sample={sample} />
  ))
  const tick = state((s) => s.socialTick)
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    let live = true
    call('account.center', { brand, id })
      .then((value) => {
        if (live) setSaved(value)
      })
      .catch(() => {
        if (live) notify(t('Could not load the saved profile.', '无法加载已保存的账号资料。'), true)
      })
      .finally(() => {
        if (live) setLoading(false)
      })
    return () => {
      live = false
    }
  }, [brand, id, instance, workId, address, tick])
  return (
    <>
      <div className="row">
        <button className="bare sm" onClick={back}>
          <ArrowLeft />
          {t('Accounts', '账号管理')}
        </button>
        <small>/</small>
        <h1>{t('Account Center', '账号中心')}</h1>
      </div>
      <section className="centerPanel">
        <div className="row centerHeader">
          <div className="push">
            <h2>
              <AccountName account={account} />
            </h2>
            <small>
              {entry.name[locale]} ·{' '}
              {workId
                ? t('Work Portal', '工作门户')
                : instance
                  ? t('Default browser session', '浏览器默认会话')
                  : t('Not bound', '未绑定')}
            </small>
          </div>
          {session}
          {instance && (
            <button className="sm" disabled={loading || !!account.pending} onClick={syncAccount}>
              <RefreshCw />
              {t('Sync', '同步')}
            </button>
          )}
          <button className="sm" onClick={edit} disabled={!!account.pending}>
            <Pencil />
            {t('Edit', '编辑')}
          </button>
          {open}
        </div>
        <div className="row centerAddress">
          <small>
            {account.centerUrl || preset
              ? t('Account Center URL', '账号中心网址')
              : t('Platform home', '平台首页')}
          </small>
          <span className="push" title={address}>
            {address}
          </span>
          <button
            className="sm bare"
            onClick={() =>
              void run(async () => {
                await navigator.clipboard.writeText(address)
                notify(t('URL copied', '已复制网址'))
              })
            }
          >
            <Copy />
            {t('Copy', '复制')}
          </button>
        </div>
      </section>
      {readable ? (
        <section className="centerPanel">
          <div className="row centerHeader">
            <h2 className="push">{t('Profile overview', '账号概览')}</h2>
            <button
              className="sm primary"
              disabled={loading || !instance || !!account.pending}
              onClick={syncAccount}
            >
              <RefreshCw />
              {t('Sync profile', '同步资料')}
            </button>
          </div>
          <Profile account={account} sample={saved} />
          <small className="centerNote">
            {!instance
              ? t(
                  'Bind DSphere Browser to read the signed-in profile.',
                  '请先绑定 DSphere 浏览器，再读取已登录的主页。'
                )
              : saved
                ? t(
                    'Saved locally from DSphere Browser. A dash means the count was unavailable.',
                    '数据来自 DSphere 浏览器，已保存至本地。横线表示未能获取该项数据。'
                  )
                : t(
                    'Read the signed-in profile in DSphere, then confirm it belongs to this account.',
                    '通过 DSphere 读取已登录的主页，确认归属后再保存。'
                  )}
          </small>
        </section>
      ) : (
        <small>
          {t(
            'You can open this page in DSphere. Profile statistics are unavailable for this address.',
            '可在 DSphere 中打开此页面。此网址暂不支持读取账号统计数据。'
          )}
        </small>
      )}
      <AccountSchedule
        account={account}
        profile={readable}
        syncNow={syncAccount}
        reference={readable ? (saved?.sample ?? null) : null}
      />
      {panel}
    </>
  )
}
