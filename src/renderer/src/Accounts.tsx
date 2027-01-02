import { useAccountOpening } from './AccountOpening'
import { Drawer } from './Drawer'
import type { Account, SessionStatus } from '../../shared/types'
import { WorkPanel } from './WorkPanel'
import { useEffect, useState } from 'react'
import {
  ArrowLeft,
  Check,
  Plus,
  Pencil,
  ChevronRight,
  Search,
  ArrowRightLeft,
  ShieldCheck,
  Link2
} from 'lucide-react'
import { platforms } from '../../shared/catalog'
import { centerPreset, validCenterUrl } from '../../shared/accountCenter'
import { AccountCenter } from './AccountCenter'
import { channelFor } from '../../shared/channels'
import { readRoutes } from '../../shared/sources'
import { AccountName, DS } from './Identity'
import { InstanceCombobox } from './Combobox'
import { useBrowserStatus } from './browser'
import { state, brand, call, run, t, refresh, notify } from './state'

function capabilitiesFor(a: Account) {
  const ch = channelFor(a.platform)
  if (ch?.manual) return t('Manual export', '仅手动导出')
  if (ch)
    return ch.draft
      ? t('Publish · Draft · Monitor', '发布 · 草稿 · 监测')
      : t('Publish · Monitor', '发布 · 监测')
  if (readRoutes[a.platform]) return t('Monitor only', '仅监测')
  if (
    a.platform === 'bluesky' ||
    (a.platform === 'mastodon' && (a.handle || a.label).toLowerCase().endsWith('@mastodon.social'))
  )
    return t('Publish · Monitor', '发布 · 监测')
  return t('Manual export', '仅手动导出')
}

function sessionLabel(status: SessionStatus | undefined) {
  switch (status) {
    case 'signed-in':
      return t('Signed in', '已登录')
    case 'browser-signed-in':
      return t('Browser signed in', '浏览器已登录')
    case 'mismatch':
      return t('Different account', '其他账号已登录')
    case 'signed-out':
      return t('Sign-in needed', '需登录')
    case 'offline':
      return t('Browser offline', '浏览器离线')
    default:
      return t('Unchecked', '未核验')
  }
}

export function SessionBadge({ status }: { status: SessionStatus | undefined }) {
  const signedIn = status === 'signed-in'
  const warning = status === 'signed-out' || status === 'offline' || status === 'mismatch'
  const hint =
    status === 'browser-signed-in'
      ? t(
          'DSphere is signed in, but the active account could not be matched to this row.',
          'DSphere 已登录，但未能确认当前登录的是此账号。'
        )
      : sessionLabel(status)
  return (
    <span
      className={'accountStatus pill ' + (signedIn ? 'ok' : warning ? 'warn' : 'muted')}
      title={hint}
    >
      <span
        className={
          'dot ' + (signedIn || status === 'browser-signed-in' ? 'online' : warning ? 'warn' : '')
        }
      />
      {sessionLabel(status)}
    </span>
  )
}

function OpenAccount({
  account,
  center = false,
  open
}: {
  account: Account
  center?: boolean
  open: (account: Account, center: boolean) => void
}) {
  const { instance, workId } = account
  if (!instance) return null
  const label = center
    ? t('Open account page in DSphere', '在 DSphere 中打开账号主页')
    : t('Open in DSphere Browser', '在 DSphere 浏览器中打开')
  const hint = account.pending
    ? t('Resolve the pending Work Portal sync first.', '请先处理待核查的工作门户同步。')
    : workId
      ? label
      : t('Open the platform in the bound browser’s default session', '在绑定浏览器的默认会话中打开平台')
  return (
    <button
      type="button"
      className="sm accountOpen"
      title={hint}
      aria-label={label}
      disabled={!!account.pending}
      onClick={(event) => {
        event.stopPropagation()
        open(account, center)
      }}
    >
      <DS />
      {center ? t('Open in DSphere', '在 DSphere 中打开') : t('Open', '打开')}
    </button>
  )
}

export function Accounts() {
  const opening = useAccountOpening(sessionLabel)
  const data = state((s) => s.data!)
  const [editing, show] = useState<Account | 'new' | null>(null)
  const [binding, setBinding] = useState<Account | null>(null)
  const [sync, setSync] = useState(false)
  const centerId = state((s) => s.accountCenterId)
  const setCenterId = (accountCenterId: string) => state.setState({ accountCenterId })
  const selectedAccount = data.accounts.find((a) => a.id === centerId)

  // Reading the session catalogue never opens a tab or runs a monitor.
  useEffect(() => {
    let running = false
    let pending = false
    let disposed = false
    async function check() {
      if (running) {
        pending = true
        return
      }
      running = true
      try {
        await call('account.refreshSessions', { brand: data.active })
      } catch {
        // Keep the saved badges if the browser is unavailable during a background read.
      } finally {
        running = false
        if (pending && !disposed) {
          pending = false
          void check()
        }
      }
    }
    void check()
    window.addEventListener('focus', check)
    return () => {
      disposed = true
      window.removeEventListener('focus', check)
    }
  }, [data.active])

  return (
    <section className="view">
      <div className="viewInner">
        {opening.panel}
        {sync && (
          <Drawer title={t('Work Portal', '工作门户')} close={() => setSync(false)} size="wide">
            <WorkPanel />
          </Drawer>
        )}
        {editing && (
          <AccountDrawer
            account={editing === 'new' ? undefined : editing}
            close={() => show(null)}
            onBindBrowser={
              editing !== 'new' && !editing.workId
                ? () => {
                    const target = editing
                    show(null)
                    setBinding(target)
                  }
                : undefined
            }
          />
        )}
        {binding && <BindBrowserDrawer account={binding} close={() => setBinding(null)} />}
        {selectedAccount ? (
          <AccountCenter
            key={JSON.stringify([
              selectedAccount.id,
              selectedAccount.instance,
              selectedAccount.workId,
              selectedAccount.centerUrl
            ])}
            account={selectedAccount}
            back={() => setCenterId('')}
            edit={() => show(selectedAccount)}
            session={<SessionBadge status={selectedAccount.sessionStatus} />}
            open={
              selectedAccount.instance ? (
                <OpenAccount open={opening.start} account={selectedAccount} center />
              ) : (
                <button className="primary" onClick={() => setBinding(selectedAccount)}>
                  <Link2 />
                  {t('Bind DSphere', '绑定浏览器')}
                </button>
              )
            }
          />
        ) : (
          <>
            <div className="heading">
              <div>
                <h1>{t('Accounts', '账号管理')}</h1>
                <small>
                  {data.accounts.length}{' '}
                  {t(
                    'accounts · Bind directly to DSphere Browser or sync via Work Portal',
                    '个账号 · 支持直接绑定 DSphere 浏览器或通过工作门户同步'
                  )}
                </small>
              </div>
              <button onClick={() => setSync(true)}>
                <ArrowRightLeft />
                {t('Work Portal', '工作门户')}
              </button>
              <button className="primary" onClick={() => show('new')}>
                <Plus />
                {t('Add account', '添加账号')}
              </button>
            </div>
            {data.accounts.length > 0 ? (
              <div className="tableCard accountsTable">
                <table>
                  <thead>
                    <tr>
                      <th>{t('Account', '账号')}</th>
                      <th>{t('DSphere Binding', 'DSphere 绑定')}</th>
                      <th>{t('Capabilities', '支持能力')}</th>
                      <th className="accountRightCol">{t('Session', '会话状态')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.accounts.map((a) => {
                      const platform = platforms.find((p) => p.id === a.platform)
                      const platformLabel = platform ? platform.name[data.locale] : a.platform
                      const canBind = !a.workId && !a.browserInstance
                      const canVerify = !!a.instance && !a.pending
                      return (
                        <tr
                          key={a.id}
                          className={'accountRow' + (a.pending ? '' : ' clickable')}
                          title={t('Account Center', '账号中心')}
                          role={a.pending ? undefined : 'button'}
                          tabIndex={a.pending ? undefined : 0}
                          onClick={() => {
                            if (!a.pending) setCenterId(a.id)
                          }}
                          onKeyDown={(e) => {
                            if (e.target !== e.currentTarget || a.pending) return
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault()
                              setCenterId(a.id)
                            }
                          }}
                        >
                          <td>
                            <div className="accountPrimaryCell">
                              <div className="accountCenterLink">
                                <AccountName account={a} />
                                {!a.pending && <ChevronRight aria-hidden />}
                              </div>
                              <small className="accountSub">{platformLabel}</small>
                            </div>
                          </td>
                          <td className="nowrapCell">
                            <small>
                              {a.pending
                                ? t('Check pending push', '待核查')
                                : a.workId
                                  ? t('Linked · Work Portal', '已关联 · 工作门户')
                                  : a.browserInstance
                                    ? t('Bound · DSphere Browser', '已绑定 · DSphere 浏览器')
                                    : t('Not bound', '未绑定')}
                            </small>
                          </td>
                          <td className="nowrapCell">
                            <small>{capabilitiesFor(a)}</small>
                          </td>
                          <td className="accountRightCol">
                            <div className="accountRight">
                              <SessionBadge status={a.sessionStatus} />
                              <div className="accountHoverActions">
                                {canBind && (
                                  <button
                                    type="button"
                                    className="sm"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      setBinding(a)
                                    }}
                                  >
                                    <Link2 />
                                    {t('Bind DSphere', '绑定浏览器')}
                                  </button>
                                )}
                                {!canBind && canVerify && (
                                  <button
                                    type="button"
                                    className="sm"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      void run(async () => {
                                        const res = await call('account.verifySession', {
                                          brand: brand(),
                                          id: a.id
                                        })
                                        await refresh()
                                        notify(
                                          t('DSphere session · ', 'DSphere 会话 · ') +
                                            sessionLabel(res.status)
                                        )
                                      })
                                    }}
                                  >
                                    <ShieldCheck />
                                    {t('Verify', '核验')}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className="sm"
                                  disabled={!!a.pending}
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    show(a)
                                  }}
                                >
                                  <Pencil />
                                  {t('Edit', '编辑')}
                                </button>
                              </div>
                              <OpenAccount open={opening.start} account={a} />
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="empty">
                <h2>{t('No accounts yet', '暂无账号')}</h2>
                <p>
                  {t(
                    'Add an account and bind it to DSphere Browser, or import from Work Portal.',
                    '添加账号并绑定到 DSphere 浏览器，或从工作门户导入。'
                  )}
                </p>
                <div className="row">
                  <button onClick={() => setSync(true)}>
                    <ArrowRightLeft />
                    {t('Work Portal', '工作门户')}
                  </button>
                  <button className="primary" onClick={() => show('new')}>
                    <Plus />
                    {t('Add account', '添加账号')}
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  )
}

function BindBrowserDrawer({ account, close }: { account: Account; close: () => void }) {
  const browser = useBrowserStatus()
  const instances = browser?.instances ?? []
  const [instance, setInstance] = useState(
    account.browserInstance || (instances.length === 1 ? instances[0].id : '')
  )
  return (
    <Drawer
      title={t('Bind DSphere Browser', '绑定 DSphere 浏览器')}
      close={close}
      actions={
        <>
          {account.browserInstance && (
            <button
              type="button"
              onClick={() =>
                run(async () => {
                  await call('account.bindBrowser', {
                    brand: brand(),
                    id: account.id,
                    instance: null
                  })
                  await refresh()
                  close()
                  notify(t('Browser binding removed', '已解除浏览器绑定'))
                })
              }
            >
              {t('Unbind', '解除绑定')}
            </button>
          )}
          <button
            className="primary"
            disabled={!instance}
            onClick={() =>
              run(async () => {
                await call('account.bindBrowser', {
                  brand: brand(),
                  id: account.id,
                  instance
                })
                await refresh()
                close()
                notify(t('Bound to DSphere Browser', '已绑定到 DSphere 浏览器'))
              })
            }
          >
            <Check />
            {t('Save binding', '保存绑定')}
          </button>
        </>
      }
    >
      <div className="form">
        <AccountName account={account} />
        <small>
          {t(
            'Choose the DSphere Browser instance signed in to this account. No passwords or cookies are read by FreeSocial.',
            '选择已登录此账号的 DSphere 浏览器实例。FreeSocial 不会读取密码或 Cookie。'
          )}
        </small>
        {instances.length ? (
          <InstanceCombobox
            instances={instances}
            value={instance}
            onChange={setInstance}
            ariaLabel={t('DSphere Browser instance', 'DSphere 浏览器实例')}
          />
        ) : (
          <small className="alert">
            {t(
              'No online DSphere Browser instance detected. Open DSphere Browser first.',
              '未检测到在线的 DSphere 浏览器实例，请先启动 DSphere 浏览器。'
            )}
          </small>
        )}
      </div>
    </Drawer>
  )
}

function AccountDrawer({
  account,
  close,
  onBindBrowser
}: {
  account?: Account
  close: () => void
  onBindBrowser?: () => void
}) {
  const [picker, picking] = useState(!account),
    [query, filter] = useState(''),
    [selected, select] = useState(account?.platform || ''),
    [label, name] = useState(account?.label || ''),
    [centerUrl, setCenterUrl] = useState(account?.centerUrl ?? centerPreset(account?.platform || ''))
  const results = platforms.filter((p) =>
    [p.name.en, p.name['zh-CN'], ...p.aliases, p.home]
      .join(' ')
      .toLowerCase()
      .includes(
        query
          .trim()
          .toLowerCase()
          .replace(/^https?:\/\//, '')
      )
  )
  const platform = platforms.find((p) => p.id === selected)
  const preset = centerPreset(selected)
  const validUrl = validCenterUrl(selected, centerUrl.trim())
  function submit() {
    if (!platform) return
    run(async () => {
      const fields = { brand: brand(), platform: platform.id, label, centerUrl: centerUrl.trim() }
      if (account) {
        try {
          await call('account.update', {
            ...fields,
            id: account.id,
            before: {
              label: account.label,
              handle: account.handle,
              centerUrl: account.centerUrl ?? null
            }
          })
        } catch (e) {
          if (e instanceof Error && e.message === 'denied')
            return notify(
              t(
                'Resolve outstanding Work requests or deliveries for this account before editing.',
                '请先处理此账号待完成的工作门户请求或发布任务。'
              ),
              true
            )
          if (e instanceof Error && e.message === 'stale') {
            await refresh()
            return notify(
              t(
                'This account changed. Reopen the editor to use the latest details.',
                '账号信息已更改。请重新打开编辑面板以使用最新信息。'
              ),
              true
            )
          }
          throw e
        }
      } else await call('account.add', fields)
      await refresh()
      close()
      notify(t('Account saved locally', '账号已在本地保存'))
    })
  }
  const unchanged =
    account &&
    account.label === label.trim() &&
    (account.centerUrl ?? preset) === (centerUrl.trim() || preset)
  return (
    <Drawer
      title={account ? t('Edit account', '编辑账号') : t('Add account', '添加账号')}
      close={close}
      actions={
        <button
          form="accountForm"
          type="submit"
          className="primary"
          disabled={picker || !platform || !label.trim() || !validUrl || unchanged}
        >
          <Check />
          {account ? t('Save changes', '保存更改') : t('Save account', '保存账号')}
        </button>
      }
    >
      {picker ? (
        <div className="form platformStep">
          <h3>{t('Choose a platform', '选择平台')}</h3>
          <label className="search">
            <Search />
            <input
              autoFocus
              type="search"
              aria-label={t('Search platforms', '搜索平台')}
              value={query}
              placeholder={t('Name, alias or domain', '名称、别名或域名')}
              onChange={(e) => {
                filter(e.target.value)
              }}
            />
          </label>
          <div className="scrollList platformPicker">
            {results.map((p) => (
              <button
                key={p.id}
                aria-pressed={selected === p.id}
                onClick={() => {
                  select(p.id)
                  if (p.id !== selected) setCenterUrl(centerPreset(p.id))
                  picking(false)
                }}
              >
                <AccountName platform={p.id} />
                <small>{new URL(p.home).hostname}</small>
                <ChevronRight />
              </button>
            ))}
            {!results.length && <p>{t('No platforms found', '没有匹配的平台')}</p>}
          </div>

          {selected && (
            <button onClick={() => picking(false)}>{t('Keep current platform', '保留当前平台')}</button>
          )}
        </div>
      ) : (
        platform && (
          <form
            id="accountForm"
            className="form accountFields"
            onSubmit={(e) => {
              e.preventDefault()
              submit()
            }}
          >
            <div className="selectedPlatform">
              {!account && (
                <button
                  type="button"
                  className="iconBtn"
                  aria-label={t('Back to platforms', '返回平台列表')}
                  title={t('Back to platforms', '返回平台列表')}
                  onClick={() => {
                    picking(true)
                    filter('')
                  }}
                >
                  <ArrowLeft aria-hidden />
                </button>
              )}
              <AccountName platform={platform.id} />
              <small>{platform.home}</small>
            </div>
            <label>
              {t('Account name', '账号名称')}
              <input
                autoFocus
                required
                value={label}
                onChange={(e) => name(e.target.value)}
                maxLength={80}
              />
            </label>
            <label>
              {t('Account Center URL', '账号中心网址')}
              <input
                type="url"
                value={centerUrl}
                placeholder={preset || t('Optional profile URL', '可选的账号主页网址')}
                onChange={(e) => setCenterUrl(e.target.value)}
                aria-invalid={!validUrl}
                maxLength={1024}
              />
              {!validUrl && (
                <small className="alert">
                  {t(
                    'Use a secure profile URL on this platform without sign-in or tracking parameters.',
                    '请使用该平台的 HTTPS 主页网址，移除登录和跟踪参数。'
                  )}
                </small>
              )}
            </label>
            {centerUrl !== preset && (
              <button type="button" className="sm ghost" onClick={() => setCenterUrl(preset)}>
                {t('Restore platform default', '恢复平台默认网址')}
              </button>
            )}
            {account && onBindBrowser && (
              <div className="formSection">
                <div className="row">
                  <span>
                    {account.browserInstance
                      ? t('Bound · DSphere Browser', '已绑定 · DSphere 浏览器')
                      : t('Not bound to DSphere Browser', '尚未绑定 DSphere 浏览器')}
                  </span>
                  <span className="push" />
                  <button type="button" className="sm" onClick={onBindBrowser}>
                    <Link2 />
                    {account.browserInstance
                      ? t('Change browser', '更换浏览器')
                      : t('Bind DSphere', '绑定浏览器')}
                  </button>
                </div>
              </div>
            )}
            <small>
              {account
                ? t(
                    'Changes stay in this workspace. Bind DSphere Browser or sync via Work Portal to automate.',
                    '更改保存在当前工作区。绑定 DSphere 浏览器或同步工作门户后即可自动化。'
                  )
                : t(
                    'After saving, click Bind DSphere or link via Work Portal to enable publishing and monitoring.',
                    '保存后，点击“绑定浏览器”或通过“工作门户”关联即可启用发布与监测。'
                  )}
            </small>
          </form>
        )
      )}
    </Drawer>
  )
}
