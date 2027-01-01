import { useBrowserStatus, browserLabel } from './browser'
import { channelFor } from '../../shared/channels'
import { useEffect, useState } from 'react'
import { ArrowDown, ArrowUp, ArrowRightLeft, Download, Link2, Search, X } from 'lucide-react'
import type { Output } from '../../shared/api'
import { brand, state, t, run, call, refresh, notify } from './state'
import { workPlatform } from '../../shared/catalog'
import { AccountName, DS } from './Identity'
import { InstanceCombobox } from './Combobox'

type Remote = Output<'work.list'>['records'][number]

function defaultHandleFor(r: Remote): string {
  const p = workPlatform(r.appName)
  const clean = r.accountName
    .normalize('NFKC')
    .replace(/[\p{Cc}\/\\]+/gu, '')
    .trim()
    .slice(0, 120)
  if (p?.identifier === 'federated') {
    return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(clean.replace(/^@/, '')) ? clean : ''
  }
  return clean
}

export function WorkPanel() {
  const { data } = state()
  const browser = useBrowserStatus()
  const [instance, pick] = useState(browser?.instances.length === 1 ? browser.instances[0].id : '')
  useEffect(() => {
    if (!instance && browser?.instances.length === 1) pick(browser.instances[0].id)
  }, [browser])
  const available = browser?.instances.some((x) => x.id === instance)
  const [list, results] = useState<Output<'work.list'>>(),
    [page, number] = useState(1),
    [query, setQuery] = useState(''),
    [socialOnly, setSocialOnly] = useState(true)
  const [id, select] = useState(''),
    [remote, choose] = useState<Remote>(),
    [comparison, preview] = useState<Output<'work.preview'>>()
  const [name, rename] = useState(''),
    [apps, options] = useState<Output<'work.apps'>>([]),
    [adding, prepare] = useState<Remote>(),
    [handle, identify] = useState('')
  const [remark, change] = useState('')
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [batchItems, setBatchItems] = useState<Array<{ remote: Remote; handle: string }> | null>(null)
  const account = data!.accounts.find((a) => a.id === id)

  function clear() {
    options([])
    prepare(undefined)
    setBatchItems(null)
    setSelectedIds([])
    preview(undefined)
    choose(undefined)
    select('')
    results(undefined)
  }

  function read(nextPage: number, nextSocialOnly = socialOnly, nextQuery = query) {
    run(async () => {
      preview(undefined)
      prepare(undefined)
      setBatchItems(null)
      setSelectedIds([])
      choose(undefined)
      results(undefined)
      const q = nextQuery.trim()
      const records = await call('work.list', {
        brand: brand(),
        instance,
        page: nextPage,
        socialOnly: nextSocialOnly,
        ...(q ? { query: q } : {})
      })
      number(nextPage)
      results(records)
    })
  }

  function target(r: Remote, localId = id) {
    return { brand: brand(), id: localId, instance, accountId: r.accountId, appId: r.appId }
  }

  function compare(r: Remote, localAccount = account) {
    if (!localAccount) return
    run(async () => {
      select(localAccount.id)
      choose(r)
      prepare(undefined)
      setBatchItems(null)
      preview(undefined)
      const diff = await call('work.preview', target(r, localAccount.id))
      preview(diff)
      change(diff.local)
      rename(localAccount.label)
      await refresh()
    })
  }

  function apply(direction: 'local' | 'pull' | 'push') {
    if (!comparison || !remote) return
    run(async () => {
      const { account: remoteAccount, remark: previous } = comparison.remote
      try {
        await call('work.apply', {
          ...target(remote),
          direction,
          local: remark,
          name,
          token: comparison.token,
          remote: previous,
          accountName: remoteAccount.accountName
        })
        if (direction === 'push') {
          const q = query.trim()
          results(
            await call('work.list', {
              brand: brand(),
              instance,
              page,
              socialOnly,
              ...(q ? { query: q } : {})
            })
          )
        }
        notify(
          direction === 'push'
            ? t('Work changes verified', '工作门户更新已核实')
            : t('Saved locally', '已在本地保存')
        )
      } finally {
        preview(undefined)
        await refresh()
      }
    })
  }

  const online = !!browser?.instances.length
  const visibleRecords =
    list?.records.filter((r) => {
      if (!socialOnly) return true
      const q = query.trim().toLowerCase()
      if (!q) return true
      const p = workPlatform(r.appName)
      return [r.accountName, r.appName, p?.name.en, p?.name['zh-CN'], p?.id]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q)
    }) ?? []

  const isImportable = (r: Remote) => {
    const p = workPlatform(r.appName)
    const linked = data!.accounts.some((a) => a.workId === r.accountId && a.instance === instance)
    return !!p && r.enabled && r.allowedActions.includes('get') && !linked
  }

  const importableVisible = visibleRecords.filter(isImportable)
  const selectedSet = new Set(selectedIds)
  const allVisibleSelected =
    importableVisible.length > 0 && importableVisible.every((r) => selectedSet.has(r.accountId))

  function toggleRow(accountId: string) {
    setSelectedIds((prev) =>
      prev.includes(accountId) ? prev.filter((x) => x !== accountId) : [...prev, accountId]
    )
  }

  function toggleSelectAll() {
    if (allVisibleSelected) {
      const visibleIds = new Set(importableVisible.map((r) => r.accountId))
      setSelectedIds((prev) => prev.filter((x) => !visibleIds.has(x)))
    } else {
      const merged = new Set(selectedIds)
      for (const r of importableVisible) merged.add(r.accountId)
      setSelectedIds([...merged])
    }
  }

  function openBatchImport() {
    const chosen = (list?.records ?? []).filter((r) => selectedSet.has(r.accountId) && isImportable(r))
    if (!chosen.length) return
    preview(undefined)
    prepare(undefined)
    setBatchItems(chosen.map((r) => ({ remote: r, handle: defaultHandleFor(r) })))
  }

  const batchValid =
    !!batchItems &&
    batchItems.length > 0 &&
    batchItems.every(({ remote: r, handle: h }) => {
      const clean = h.normalize('NFKC').replace(/^@/, '').trim()
      if (!clean || /[\p{Cc}\/\\]/u.test(clean)) return false
      const p = workPlatform(r.appName)
      if (p?.identifier === 'federated') return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(clean)
      return true
    })

  return (
    <div className="work">
      <div className="workBar">
        <DS />
        <h2>DSphere Work Portal</h2>
        <span className={'pill ' + (online ? 'ok' : 'warn')}>
          <span className={'dot ' + (online ? 'online' : 'warn')} />
          <span role="status">{browserLabel(browser)}</span>
        </span>
        <span className="push" />
        {browser?.instances.length ? (
          <>
            <div className="workInstance">
              <InstanceCombobox
                instances={browser.instances}
                value={instance}
                ariaLabel={t('Browser', '浏览器')}
                onChange={(next) => {
                  clear()
                  pick(next)
                }}
              />
            </div>
            <button className="primary" disabled={!available} onClick={() => read(1)}>
              {t('Read Work accounts', '读取门户账号')}
            </button>
          </>
        ) : null}
      </div>

      <p>
        {t(
          'Import one or more social accounts from DSphere Work Portal, or link and sync with an existing local account. Credentials are never mirrored.',
          '从 DSphere 工作门户单个或批量导入社媒账号，或与本地账号关联并双向同步名称与备注。不会同步任何登录凭据。'
        )}
      </p>

      {browser && !browser.instances.length ? (
        <div className="empty">
          <p>
            {t(
              'No connected browser. Open DSphere Browser to read Work Portal accounts.',
              '没有已连接的浏览器。请先打开 DSphere 浏览器后再读取工作门户账号。'
            )}
          </p>
        </div>
      ) : null}

      {available && list && !comparison && !adding && !batchItems && (
        <div className="workContent">
          <div className="workToolbar">
            <div className="segmented" role="group" aria-label={t('Account scope', '账号范围')}>
              <button
                type="button"
                aria-pressed={socialOnly}
                onClick={() => {
                  setSocialOnly(true)
                  read(1, true)
                }}
              >
                {t('Social platforms', '社媒平台')}
                {socialOnly ? ` (${list.total})` : ''}
              </button>
              <button
                type="button"
                aria-pressed={!socialOnly}
                onClick={() => {
                  setSocialOnly(false)
                  read(1, false)
                }}
              >
                {t('All Work accounts', '全部门户账号')}
                {` (${list.totalAll})`}
              </button>
            </div>
            <form
              className="row workSearchForm"
              onSubmit={(e) => {
                e.preventDefault()
                read(1)
              }}
            >
              <label className="search push">
                <Search />
                <input
                  type="search"
                  value={query}
                  maxLength={200}
                  placeholder={t('Filter by platform or account name', '按平台或账号名称搜索')}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </label>
              <button type="submit" className="sm">
                {t('Search', '搜索')}
              </button>
            </form>
          </div>

          {data!.accounts.length > 0 && (
            <div className="workLocalBar">
              <div className="row" style={{ flexWrap: 'wrap' }}>
                <small>
                  {t('Link to an existing local account (optional):', '关联已有本地账号（可选）：')}
                </small>
                <div className="chipRow">
                  {data!.accounts.map((a) => (
                    <button
                      type="button"
                      key={a.id}
                      className="sm"
                      disabled={!!a.instance && a.instance !== instance}
                      aria-pressed={id === a.id}
                      onClick={() => {
                        options([])
                        prepare(undefined)
                        setBatchItems(null)
                        preview(undefined)
                        choose(undefined)
                        if (id === a.id) {
                          select('')
                          change('')
                        } else {
                          select(a.id)
                          change(a.remark || '')
                        }
                      }}
                    >
                      <AccountName account={a} />
                      {a.workId && <span className="pill ok">{t('Linked', '已关联')}</span>}
                    </button>
                  ))}
                </div>
              </div>

              {account && !account.workId && (
                <div className="workLocalActions">
                  <div className="row" style={{ flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="sm"
                      onClick={() =>
                        run(async () => {
                          const found = await call('work.apps', {
                            brand: brand(),
                            id: account.id,
                            instance
                          })
                          options(found)
                          if (!found.length)
                            notify(
                              t('No eligible Work application found.', '没有可创建账号的门户应用。')
                            )
                        })
                      }
                    >
                      {t('Find Work application', '查找工作门户应用')}
                    </button>
                    {apps.map((app) => (
                      <button
                        type="button"
                        key={app.appId}
                        className="sm primary"
                        onClick={() =>
                          run(async () => {
                            const done = await call('work.create', {
                              brand: brand(),
                              instance,
                              id: account.id,
                              appId: app.appId,
                              remark
                            })
                            notify(
                              done
                                ? t('Created and verified', '创建并核实成功')
                                : t(
                                    'Complete the DSphere form, then check again.',
                                    '请完成 DSphere 表单后再次核查。'
                                  )
                            )
                            await refresh()
                            if (done) clear()
                          })
                        }
                      >
                        {t('Create in Work or check status', '在门户创建或检查进度')} · {app.appName}
                      </button>
                    ))}
                  </div>
                  {apps.length > 0 && (
                    <label className="stack">
                      {t('Remark', '备注')}
                      <input value={remark} onChange={(e) => change(e.target.value)} maxLength={2000} />
                    </label>
                  )}
                </div>
              )}

              {account?.workId && (
                <div className="row">
                  <button
                    type="button"
                    className="sm ghost"
                    disabled={!!account.pending}
                    onClick={() =>
                      run(async () => {
                        await call('work.unlink', {
                          brand: brand(),
                          id: account.id,
                          accountId: account.workId!
                        })
                        clear()
                        await refresh()
                      })
                    }
                  >
                    {t('Unlink locally only', '仅解除本地关联')}
                  </button>
                </div>
              )}
            </div>
          )}

          {importableVisible.length > 0 && (
            <div className="workSelectBar">
              <label className="workCheckLabel">
                <input
                  type="checkbox"
                  checked={allVisibleSelected}
                  onChange={toggleSelectAll}
                  aria-label={t('Select all importable accounts', '全选可导入账号')}
                />
                <span>
                  {allVisibleSelected
                    ? t('Deselect all', '取消全选')
                    : t(
                        `Select all (${importableVisible.length})`,
                        `全选可导入 (${importableVisible.length})`
                      )}
                </span>
              </label>
              <span className="push" />
              {selectedIds.length > 0 && (
                <>
                  <small>{t(`${selectedIds.length} selected`, `已选 ${selectedIds.length} 个`)}</small>
                  <button type="button" className="sm ghost" onClick={() => setSelectedIds([])}>
                    {t('Clear', '清空')}
                  </button>
                  <button type="button" className="sm primary" onClick={openBatchImport}>
                    <Download />
                    {t(`Import selected (${selectedIds.length})`, `批量导入 (${selectedIds.length})`)}
                  </button>
                </>
              )}
            </div>
          )}

          {visibleRecords.length > 0 ? (
            <div className="workListCard">
              {visibleRecords.map((r) => {
                const p = workPlatform(r.appName)
                const linkedLocal = data!.accounts.find(
                  (a) => a.workId === r.accountId && a.instance === instance
                )
                const canRead = r.enabled && r.allowedActions.includes('get')
                const canLinkSelected =
                  !!p &&
                  !!account &&
                  p.id === account.platform &&
                  canRead &&
                  (!account.workId ||
                    (account.workId === r.accountId && account.application === r.appId))
                const canImport = !!p && canRead && !linkedLocal
                const checked = selectedSet.has(r.accountId)

                const rowClick = () => {
                  if (canImport) return toggleRow(r.accountId)
                  if (linkedLocal && canRead) return compare(r, linkedLocal)
                  if (canLinkSelected && account) return compare(r, account)
                }
                const clickable = canImport || (linkedLocal && canRead) || canLinkSelected

                return (
                  <div
                    className={
                      'workRow' + (clickable ? ' clickable' : ' disabled') + (checked ? ' selected' : '')
                    }
                    key={r.accountId}
                  >
                    {canImport ? (
                      <input
                        type="checkbox"
                        className="workCheckbox"
                        checked={checked}
                        aria-label={t('Select ', '选择 ') + r.accountName}
                        onChange={() => toggleRow(r.accountId)}
                      />
                    ) : (
                      <span className="workCheckboxSpacer" aria-hidden />
                    )}

                    <button
                      type="button"
                      className="workRowMain"
                      disabled={!clickable}
                      onClick={rowClick}
                    >
                      {p ? (
                        <AccountName
                          account={{ id: '', platform: p.id, label: r.accountName, handle: '' }}
                        />
                      ) : (
                        <span className="workRowUnknown">
                          <strong>{r.accountName || t('Unnamed account', '未命名账号')}</strong>
                        </span>
                      )}
                      <small className="workRowApp">{r.appName}</small>
                    </button>

                    <div className="workRowActions">
                      {!p && <span className="pill muted">{t('Non-social', '非社媒平台')}</span>}
                      {p && !r.enabled && <span className="pill warn">{t('Disabled', '已停用')}</span>}
                      {linkedLocal && (
                        <span className="pill ok">
                          <span className="dot online" />
                          {t('Linked', '已关联')}
                        </span>
                      )}
                      {linkedLocal && canRead && (
                        <button type="button" className="sm" onClick={() => compare(r, linkedLocal)}>
                          <ArrowRightLeft />
                          {t('Sync', '同步')}
                        </button>
                      )}
                      {!linkedLocal && canLinkSelected && account && (
                        <button type="button" className="sm" onClick={() => compare(r, account)}>
                          <Link2 />
                          {t('Link & sync', '关联并同步')}
                        </button>
                      )}
                      {canImport && (
                        <button
                          type="button"
                          className="sm"
                          onClick={() => {
                            preview(undefined)
                            setBatchItems(null)
                            prepare(r)
                            identify('')
                          }}
                        >
                          {t('Import', '导入')}
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          ) : (
            <div className="empty">
              <h2>
                {socialOnly
                  ? t('No matching social accounts found', '未找到匹配的社媒账号')
                  : t('No Work accounts on this page', '当前页无门户账号')}
              </h2>
              <p>
                {socialOnly
                  ? t(
                      'Try clearing your search, or switch to “All Work accounts” to inspect every record in DSphere Work Portal.',
                      '请尝试清空搜索词，或切换到“全部门户账号”查看 DSphere 工作门户中的所有记录。'
                    )
                  : t('Adjust your search keyword and try again.', '请调整搜索关键词后重试。')}
              </p>
            </div>
          )}

          {!socialOnly && list.total > 50 && (
            <div className="workPager">
              <button type="button" className="sm" disabled={page <= 1} onClick={() => read(page - 1)}>
                ‹ {t('Previous', '上一页')}
              </button>
              <small>
                {page} / {Math.max(1, Math.ceil(list.total / 50))}
              </small>
              <button
                type="button"
                className="sm"
                disabled={page * 50 >= list.total}
                onClick={() => read(page + 1)}
              >
                {t('Next', '下一页')} ›
              </button>
            </div>
          )}
        </div>
      )}

      {batchItems && (
        <div className="card form">
          <div className="row">
            <h3>
              {t(
                `Import ${batchItems.length} accounts from Work Portal`,
                `批量导入 ${batchItems.length} 个门户账号`
              )}
            </h3>
            <span className="push" />
            <button type="button" className="sm ghost" onClick={() => setBatchItems(null)}>
              {t('Back to list', '返回列表')}
            </button>
          </div>
          <small>
            {t(
              'Review or edit the public social handle for each selected account (never enter a password).',
              '请核对或编辑每个账号的公开标识（切勿输入密码）。'
            )}
          </small>
          <div className="workBatchList">
            {batchItems.map((entry, idx) => {
              const p = workPlatform(entry.remote.appName)!
              return (
                <div className="workBatchItem" key={entry.remote.accountId}>
                  <div className="row">
                    <AccountName
                      account={{
                        id: '',
                        platform: p.id,
                        label: entry.remote.accountName,
                        handle: ''
                      }}
                    />
                    <small className="push">{entry.remote.appName}</small>
                    {batchItems.length > 1 && (
                      <button
                        type="button"
                        className="iconBtn"
                        aria-label={t('Remove from batch', '移出批量列表')}
                        onClick={() =>
                          setBatchItems((prev) => (prev ? prev.filter((_, i) => i !== idx) : null))
                        }
                      >
                        <X />
                      </button>
                    )}
                  </div>
                  <input
                    value={entry.handle}
                    maxLength={120}
                    aria-label={t('Public handle for ', '公开标识：') + entry.remote.accountName}
                    placeholder={
                      p.identifier === 'federated'
                        ? '@user@server.example'
                        : t('Public handle or profile ID', '公开标识或主页 ID')
                    }
                    onChange={(e) =>
                      setBatchItems((prev) =>
                        prev
                          ? prev.map((row, i) => (i === idx ? { ...row, handle: e.target.value } : row))
                          : null
                      )
                    }
                  />
                </div>
              )
            })}
          </div>
          <div className="row">
            <button
              type="button"
              className="primary"
              disabled={!batchValid}
              onClick={() =>
                run(async () => {
                  const res = await call('work.importBatch', {
                    brand: brand(),
                    instance,
                    items: batchItems.map(({ remote: r, handle: h }) => ({
                      appId: r.appId,
                      accountId: r.accountId,
                      accountName: r.accountName,
                      handle: h.trim()
                    }))
                  })
                  await refresh()
                  setBatchItems(null)
                  setSelectedIds([])
                  notify(
                    res.failed || res.duplicates
                      ? t(
                          `Imported ${res.imported} · ${res.duplicates} skipped · ${res.failed} failed`,
                          `已导入 ${res.imported} 个 · 跳过 ${res.duplicates} 个 · 失败 ${res.failed} 个`
                        )
                      : t(
                          `Imported and linked ${res.imported} account(s)`,
                          `已导入并关联 ${res.imported} 个账号`
                        ),
                    res.imported === 0 && res.failed > 0
                  )
                })
              }
            >
              <Download />
              {t(`Import ${batchItems.length} accounts`, `导入 ${batchItems.length} 个账号`)}
            </button>
            <button type="button" onClick={() => setBatchItems(null)}>
              {t('Cancel', '取消')}
            </button>
          </div>
        </div>
      )}

      {(adding || comparison) && (
        <div className="card form">
          <h3>{adding ? t('Import account', '导入账号') : t('Preview sync', '预览同步')}</h3>
          {adding && (
            <>
              <AccountName
                account={{
                  platform: workPlatform(adding.appName)!.id,
                  label: adding.accountName,
                  id: '',
                  handle: ''
                }}
              />
              <small>{adding.appName}</small>
              <label>
                {t('Public social handle (never a password)', '公开账号标识（切勿输入密码）')}
                <input
                  autoFocus
                  value={handle}
                  maxLength={120}
                  placeholder={t('e.g. @username or public profile ID', '例如 @用户名或公开主页 ID')}
                  onChange={(e) => identify(e.target.value)}
                />
              </label>
              {channelFor(workPlatform(adding.appName)!.id) && (
                <small>
                  {workPlatform(adding.appName)!.id === 'weixin-official'
                    ? t(
                        'Use the public profile identifier (__biz) when available. Never paste a console URL or a sign-in value.',
                        '如有公开主页标识（__biz），请填写该标识。请勿粘贴后台网址或登录凭据。'
                      )
                    : t(
                        'Use the identifier from the public profile address after ',
                        '请填写公开主页地址中此路径后的标识 '
                      ) + channelFor(workPlatform(adding.appName)!.id)!.profile}
                </small>
              )}
              <div className="row">
                <button
                  type="button"
                  className="primary"
                  disabled={!handle.trim()}
                  onClick={() =>
                    run(async () => {
                      await call('work.import', {
                        brand: brand(),
                        accountId: adding.accountId,
                        accountName: adding.accountName,
                        appId: adding.appId,
                        instance,
                        handle
                      })
                      await refresh()
                      clear()
                      notify(t('Imported and linked', '已导入并关联'))
                    })
                  }
                >
                  {t('Import name and remark', '导入名称和备注')}
                </button>
                <button type="button" onClick={() => prepare(undefined)}>
                  {t('Cancel', '取消')}
                </button>
              </div>
            </>
          )}
          {comparison && remote && account && (
            <>
              <AccountName account={{ ...account, label: comparison.remote.account.accountName }} />
              <small>
                {remote.appName} ·{' '}
                {t(
                  'Confirm this is the intended account. Sign-in details are excluded.',
                  '请核实账号。不会同步登录凭据。'
                )}
              </small>
              {comparison.pending ? (
                <strong className="alert">
                  {t(
                    'Previous push unconfirmed. Check Work Portal before retrying.',
                    '上次推送结果未知。请在工作门户核查。'
                  )}
                </strong>
              ) : (
                <>
                  {comparison.baseName &&
                    comparison.baseName !== name &&
                    comparison.baseName !== comparison.remote.account.accountName &&
                    name !== comparison.remote.account.accountName && (
                      <b className="alert">
                        {t(
                          'Both names changed. Choose a direction or cancel.',
                          '两边的名称都已更改，请选择方向或取消。'
                        )}
                      </b>
                    )}
                  <label>
                    {t('Local account name', '本地账号名称')}
                    <span className="row">
                      <AccountName platform={account.platform} />
                      <input value={name} maxLength={80} onChange={(e) => rename(e.target.value)} />
                    </span>
                  </label>
                  {comparison.base !== null &&
                    comparison.base !== comparison.remote.remark &&
                    comparison.base !== remark &&
                    remark !== comparison.remote.remark && (
                      <b className="alert">
                        {t('Conflict · both remarks changed', '冲突 · 两边备注都已修改')}
                      </b>
                    )}
                  <label>
                    {t('Local remark', '本地备注')}
                    <textarea
                      rows={3}
                      value={remark}
                      maxLength={2000}
                      onChange={(e) => change(e.target.value)}
                    />
                  </label>
                  <label>
                    {t('Work Portal remark', '工作门户备注')}
                    <textarea rows={3} readOnly value={comparison.remote.remark} />
                  </label>
                  <div className="row" style={{ flexWrap: 'wrap' }}>
                    <button type="button" onClick={() => apply('local')}>
                      {t('Link and save locally', '关联并在本地保存')}
                    </button>
                    <button type="button" className="primary" onClick={() => apply('pull')}>
                      <ArrowDown />
                      {t('Pull name and remark', '拉取名称和备注')}
                    </button>
                    <button
                      type="button"
                      disabled={
                        !comparison.remote.account.allowedActions.includes('update') ||
                        (remark === comparison.remote.remark &&
                          name === comparison.remote.account.accountName)
                      }
                      onClick={() => apply('push')}
                    >
                      <ArrowUp />
                      {t('Push name and remark…', '推送名称和备注…')}
                    </button>
                  </div>
                </>
              )}
              <div className="row">
                <button type="button" className="ghost" onClick={() => preview(undefined)}>
                  {t('Cancel preview', '取消预览')}
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}
