import { Checkpoints } from './Checkpoints'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ChevronRight, Copy, Newspaper, RefreshCw, Search } from 'lucide-react'
import type { Output } from '../../shared/api'
import type { Account, Locale } from '../../shared/types'
import { AccountCombobox } from './Combobox'
import { AccountName, DS } from './Identity'
import { PostComments } from './PostComments'
import { accountMonitorable, postMetricLabels } from './Social'
import { brand, call, go, notify, run, set, state, t } from './state'
import { SyncPosts } from './PostSync'
import './posts.css'

type Post = Output<'social.posts'>[number]
const columns = ['views', 'reads', 'likes', 'comments', 'shares']
function lastRead(post: Post) {
  return Math.max(post.observedAt ?? 0, post.syncedAt ?? 0)
}

function hasNewerListingLikes(post: Post) {
  return (
    post.listingLikes !== null &&
    (post.metrics.likes === undefined || (post.syncedAt ?? 0) > (post.observedAt ?? 0))
  )
}

function count(post: Post, key: string, locale: Locale) {
  if (key === 'views' && post.metrics.views === undefined && post.listingViews !== null)
    return post.listingViews
  const value = key === 'likes' && hasNewerListingLikes(post) ? post.listingLikes : post.metrics[key]
  return typeof value === 'number' ? value.toLocaleString(locale) : (value ?? '—')
}

function PostDetails({
  post,
  account,
  locale,
  back,
  read
}: {
  post: Post
  account: Account
  locale: Locale
  back: () => void
  read: () => void
}) {
  const labels = postMetricLabels()
  const heading = useRef<HTMLHeadingElement>(null)
  useLayoutEffect(() => {
    heading.current?.focus({ preventScroll: true })
  }, [])
  return (
    <section className="view postDetailsView">
      <div className="viewInner postDetails">
        <div className="row">
          <button className="bare sm postBack" onClick={back}>
            <ArrowLeft />
            {t('Posts', '已发布内容')}
          </button>
          <small>/</small>
          <h1 tabIndex={-1} ref={heading}>
            {t('Post details', '内容详情')}
          </h1>
          <span className="push" />
          {post.url && accountMonitorable(account) && (
            <button className="primary" onClick={read}>
              <RefreshCw />
              {t('Refresh metrics', '刷新数据')}
            </button>
          )}
        </div>
        <section className="centerPanel">
          <div className="postSummary">
            <div className="row">
              <AccountName account={account} />
              <span className="push" />
              <small>
                {post.verified
                  ? t('Verified publication', '已核实发布')
                  : post.syncedAt !== null
                    ? t('Account sync', '账号同步')
                    : t('Post page', '内容页采集')}
              </small>
            </div>
            <h2>{post.title || t('Published post', '已发布内容')}</h2>
            {post.syncedAt !== null && (
              <small>
                {t('Last synced from account', '账号最近同步')} ·{' '}
                {new Date(post.syncedAt).toLocaleString(locale)}
              </small>
            )}
          </div>
          {post.url ? (
            <div className="row centerAddress">
              <span title={post.url} className="push postLink">
                {post.url}
              </span>
              <button
                className="sm"
                onClick={() =>
                  run(async () => {
                    await navigator.clipboard.writeText(post.url)
                    notify(t('Link copied', '已复制链接'))
                  })
                }
              >
                <Copy />
                {t('Copy link', '复制链接')}
              </button>
            </div>
          ) : (
            <small className="centerNote">
              {t('The account listing did not provide a post link.', '账号列表未提供此条内容的链接。')}
            </small>
          )}
        </section>
        <section className="centerPanel postEngagement">
          <h2>{t('Engagement', '互动数据')}</h2>
          <dl className="postMetrics">
            {Object.entries(labels)
              .filter(
                ([key]) => columns.includes(key) || key === 'saves' || post.metrics[key] !== undefined
              )
              .map(([key, label]) => (
                <div key={key}>
                  <dt>{label}</dt>
                  <dd>{count(post, key, locale)}</dd>
                </div>
              ))}
          </dl>
          <div className="postNotes">
            <small>
              {post.observedAt === null
                ? t('No post page reading yet.', '尚未采集内容页数据。')
                : t('Post page last read', '内容页最近采集') +
                  ' · ' +
                  new Date(post.observedAt).toLocaleString(locale)}
              {post.partial && t(' · Partial sample', ' · 部分采集')}
            </small>
            {post.collectedComments !== null && (
              <small>
                {t(
                  `Comments captured in this reading: ${post.collectedComments}`,
                  `本次采集评论 ${post.collectedComments} 条`
                )}
              </small>
            )}
            {post.listingViews !== null && post.metrics.views === undefined && (
              <small>{t('Views come from the account listing.', '播放量来自账号作品列表。')}</small>
            )}
            {hasNewerListingLikes(post) && (
              <small>{t('Likes come from the account listing.', '点赞数来自账号内容列表。')}</small>
            )}
            <small>{t('A dash means no reading was saved.', '横线表示未采集到这项数据。')}</small>
          </div>
        </section>
        <PostComments account={account} post={post} />
      </div>
    </section>
  )
}

function PostGroup({
  account,
  posts,
  locale,
  inspect,
  limit,
  expand,
  sync
}: {
  account: Account
  posts: Post[]
  locale: Locale
  inspect: (post: Post) => void
  limit: number
  expand: () => void
  sync?: () => void
}) {
  const labels = postMetricLabels()
  return (
    <section className="postGroup">
      <div className="row">
        <AccountName account={account} />
        <span className="pill muted">{posts.length}</span>
        <span className="push" />
        {sync && accountMonitorable(account) && (
          <button className="sm ghost" onClick={sync}>
            <DS />
            {t('Sync posts', '同步作品')}
          </button>
        )}
      </div>
      <div className="tableCard">
        <table>
          <thead>
            <tr>
              <th>{t('Post', '内容')}</th>
              {columns.map((key) => (
                <th key={key}>{labels[key]}</th>
              ))}
              <th>{t('Last read', '最近采集')}</th>
              <th aria-label={t('Details', '详情')} />
            </tr>
          </thead>
          <tbody>
            {posts.slice(0, limit).map((post) => (
              <tr key={post.key} onClick={() => inspect(post)}>
                <td>
                  <button
                    className="postName"
                    data-account={post.account}
                    data-key={post.key}
                    title={post.title || post.url}
                  >
                    <span>{post.title || post.url}</span>
                    {post.title && <small>{post.url || t('Link unavailable', '无可用链接')}</small>}
                  </button>
                </td>
                {columns.map((key) => (
                  <td key={key}>{count(post, key, locale)}</td>
                ))}
                <td>
                  <small>
                    {lastRead(post)
                      ? new Date(lastRead(post)).toLocaleString(locale, {
                          dateStyle: 'short',
                          timeStyle: 'short'
                        })
                      : '—'}
                  </small>
                </td>
                <td>
                  <ChevronRight aria-hidden />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {limit < posts.length && (
        <button className="sm ghost" onClick={expand}>
          {t('Show more', '显示更多')} ({posts.length - limit})
        </button>
      )}
    </section>
  )
}

export function Posts() {
  const { data, socialTick, selectedPost: selected } = state()
  const { accounts, active, locale } = data!
  const [posts, update] = useState<Post[]>()
  const [failed, fail] = useState(false)
  const [filter, select] = useState('')
  const [search, query] = useState('')
  const [limits, expand] = useState<Record<string, number>>({})
  const list = useRef<HTMLElement>(null)
  const previous = useRef<{ account: string; key: string; top: number } | null>(null)
  const [timed, toggleTimed] = useState(false)
  const [syncTarget, showSync] = useState<string>()
  const [refreshing, refreshPost] = useState(false)
  const sequence = useRef(0)
  async function reload() {
    const current = ++sequence.current
    fail(false)
    try {
      const result = await call('social.posts', { brand: active })
      if (current === sequence.current && active === brand()) update(result)
    } catch {
      if (current === sequence.current) fail(true)
    }
  }
  useEffect(() => {
    void reload()
    return () => {
      sequence.current++
    }
  }, [active, socialTick])
  const account = accounts.find((a) => a.id === filter)
  const term = search.trim().toLowerCase()
  const groups = useMemo(() => {
    const map = new Map<string, Post[]>()
    for (const post of posts ?? []) {
      if (account && post.account !== account.id) continue
      if (term && ![post.title, post.url].some((s) => s.toLowerCase().includes(term))) continue
      const rows = map.get(post.account) ?? []
      rows.push(post)
      map.set(post.account, rows)
    }
    return accounts.flatMap((a) => {
      const rows = map.get(a.id)
      return rows ? [{ account: a, posts: rows.sort((a, b) => lastRead(b) - lastRead(a)) }] : []
    })
  }, [posts, accounts, account, term])
  const count = groups.reduce((n, g) => n + g.posts.length, 0)
  const current = posts?.find((p) => p.account === selected?.account && p.key === selected.key)
  const owner = accounts.find((a) => a.id === current?.account)
  useLayoutEffect(() => {
    const saved = previous.current
    if (!saved || !list.current) return
    previous.current = null
    list.current.scrollTop = saved.top
    const buttons = list.current.querySelectorAll<HTMLButtonElement>('.postName')
    Array.from(buttons)
      .find((button) => button.dataset.account === saved.account && button.dataset.key === saved.key)
      ?.focus({ preventScroll: true })
  }, [current, owner])
  const connected = accounts.filter(accountMonitorable)
  const eligible = account ? accountMonitorable(account) : connected.length > 0
  const targetAccount = account ?? (connected.length === 1 ? connected[0] : undefined)
  if (current && owner)
    return (
      <>
        <PostDetails
          key={JSON.stringify([owner.id, owner.instance, owner.workId, current.key])}
          account={owner}
          post={current}
          locale={locale}
          back={() => go('posts')}
          read={() => refreshPost(true)}
        />
        {refreshing && (
          <SyncPosts
            key={current.key}
            accounts={connected}
            initial={owner.id}
            post={current}
            close={() => refreshPost(false)}
            reload={reload}
          />
        )}
      </>
    )
  return (
    <section className="view postsView" ref={list}>
      <div className="viewInner">
        <div className="heading">
          <div>
            <h1>{t('Posts', '已发布内容')}</h1>
            <small>
              {t(
                `${count} ${count === 1 ? 'post' : 'posts'} · ${groups.length} ${groups.length === 1 ? 'account' : 'accounts'} · Saved locally`,
                `${count} 条内容 · ${groups.length} 个账号 · 已保存到本机`
              )}
            </small>
          </div>
          <div className="row">
            {accounts.length > 0 && (
              <button onClick={() => toggleTimed(true)}>{t('Checkpoints', '定时采集')}</button>
            )}
            {eligible ? (
              <button className="primary" onClick={() => showSync(targetAccount?.id ?? '')}>
                <DS />
                {t('Sync posts', '同步作品')}
              </button>
            ) : (
              <button onClick={() => go('accounts')}>{t('Manage accounts', '管理账号')}</button>
            )}
          </div>
        </div>
        {timed && (
          <Checkpoints
            key={active}
            accounts={accounts}
            initial={targetAccount?.id}
            close={() => toggleTimed(false)}
          />
        )}
        <div className="postsFilter">
          <AccountCombobox
            accounts={accounts}
            value={account?.id ?? ''}
            onChange={select}
            includeAllLabel={t('All accounts', '全部账号')}
            ariaLabel={t('Filter by account', '按账号筛选')}
          />
          <label className="search">
            <Search />
            <input
              type="search"
              value={search}
              onChange={(e) => query(e.target.value)}
              aria-label={t('Search posts', '搜索内容')}
              placeholder={t('Search title or link', '搜索标题或链接')}
            />
          </label>
        </div>
        {failed ? (
          <div className="empty" role="alert">
            {t('Could not load saved posts.', '无法加载已保存的内容。')}
            <button onClick={reload}>{t('Retry', '重试')}</button>
          </div>
        ) : !posts ? (
          <small role="status">{t('Loading posts…', '正在加载内容…')}</small>
        ) : !groups.length ? (
          <div className="empty">
            <Newspaper />
            <h2>
              {term
                ? t('No matching posts', '未找到匹配的内容')
                : t('No saved posts yet', '暂无已保存的内容')}
            </h2>
            {term ? (
              <button onClick={() => query('')}>{t('Clear search', '清空搜索')}</button>
            ) : (
              <p>
                {eligible
                  ? t(
                      'Sync posts from a connected account through DSphere Browser.',
                      '点击“同步作品”，通过 DSphere 浏览器读取账号已发布的内容。'
                    )
                  : t('Connect a supported account to sync its posts.', '请先绑定支持采集的账号。')}
              </p>
            )}
          </div>
        ) : (
          groups.map((g) => (
            <PostGroup
              key={g.account.id}
              {...g}
              locale={locale}
              limit={limits[g.account.id] ?? 25}
              expand={() =>
                expand((saved) => ({ ...saved, [g.account.id]: (saved[g.account.id] ?? 25) + 25 }))
              }
              inspect={(p) => {
                refreshPost(false)
                previous.current = { account: p.account, key: p.key, top: list.current?.scrollTop ?? 0 }
                set({ selectedPost: { account: p.account, key: p.key } })
              }}
              sync={targetAccount ? undefined : () => showSync(g.account.id)}
            />
          ))
        )}
      </div>
      {syncTarget !== undefined && (
        <SyncPosts
          key={active}
          accounts={connected}
          initial={syncTarget}
          close={() => showSync(undefined)}
          reload={reload}
        />
      )}
    </section>
  )
}
