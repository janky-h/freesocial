import { useEffect, useState } from 'react'
import { Check, MessageSquare, Reply, Search } from 'lucide-react'
import type { Output } from '../../shared/api'
import type { Account } from '../../shared/types'
import { AccountName } from './Identity'
import { accountAutomated, accountMonitorable, CommentReply, type ReplyTarget } from './Social'
import { call, run, state, t } from './state'

type Comment = Output<'social.postComments'>[number]

export function PostComments({
  account,
  post
}: {
  account: Account
  post: Output<'social.posts'>[number]
}) {
  const { id, instance, workId } = account
  const { data, busy, socialTick } = state()
  const workspace = data!.active
  const [rows, update] = useState<Comment[]>()
  const [reply, select] = useState<ReplyTarget>()
  const [failed, fail] = useState(false)
  const [revision, retry] = useState(0)
  const [query, search] = useState('')
  const [unread, filter] = useState(false)
  const [limit, show] = useState(25)
  useEffect(() => {
    if (!post.url || !instance) return
    let live = true
    fail(false)
    call('social.postComments', {
      brand: workspace,
      id,
      instance,
      workId: workId ?? null,
      postUrl: post.url
    })
      .then((saved) => {
        if (live) update(saved)
      })
      .catch(() => {
        if (live) fail(true)
      })
    return () => {
      live = false
    }
  }, [workspace, id, instance, workId, post.url, post.observedAt, socialTick, revision])

  const term = query.trim().toLowerCase()
  const unreadCount = rows?.filter((row) => row.seen === false).length ?? 0
  const visible =
    rows?.filter(
      (row) =>
        (!unread || row.seen === false) &&
        (!term || [row.author, row.body].some((value) => value.toLowerCase().includes(term)))
    ) ?? []
  return (
    <section className="centerPanel postComments" aria-labelledby="post-comments">
      <div className="row centerHeader">
        <h2 id="post-comments">{t('Comments', '评论')}</h2>
        {rows && !failed && (
          <small>{t(`${rows.length} saved locally`, `本机已保存 ${rows.length} 条`)}</small>
        )}
        {!!rows?.length && !failed && (
          <>
            <span className="push" />
            <div className="segmented">
              <button
                aria-pressed={!unread}
                onClick={() => {
                  filter(false)
                  show(25)
                }}
              >
                {t('All', '全部')}
              </button>
              <button
                aria-pressed={unread}
                onClick={() => {
                  filter(true)
                  show(25)
                }}
              >
                {t('Unread', '未读')} ({unreadCount})
              </button>
            </div>
            <label className="search">
              <Search />
              <input
                type="search"
                value={query}
                aria-label={t('Search comments', '搜索评论')}
                placeholder={t('Search author or comment', '搜索作者或评论')}
                onChange={(e) => {
                  search(e.target.value)
                  show(25)
                }}
              />
            </label>
          </>
        )}
      </div>
      {!post.url || !instance ? (
        <small className="centerNote">
          {t('Comments require a linked post.', '缺少内容链接，无法查看评论。')}
        </small>
      ) : failed ? (
        <div className="row centerNote" role="alert">
          {t('Could not load saved comments.', '无法加载已保存的评论。')}
          <button className="sm" onClick={() => retry((n) => n + 1)}>
            {t('Retry', '重试')}
          </button>
        </div>
      ) : !rows ? (
        <small className="centerNote" role="status">
          {t('Loading comments…', '正在加载评论…')}
        </small>
      ) : !visible.length ? (
        <div className="postCommentsEmpty" role="status">
          <MessageSquare aria-hidden />
          {!rows.length
            ? post.observedAt === null && accountMonitorable(account)
              ? t(
                  'No post page reading yet. Refresh metrics to check for visible comments.',
                  '尚未采集内容页。刷新数据后可查看采集到的评论。'
                )
              : t('No comments saved for this post.', '这条内容尚无已保存的评论。')
            : term
              ? t('No matching comments', '未找到匹配的评论')
              : t('No unread comments', '暂无未读评论')}
        </div>
      ) : (
        <ul>
          {visible.slice(0, limit).map((row) => (
            <li key={row.key}>
              <div className="row">
                <AccountName account={{ ...account, label: row.author || t('Unknown', '未知') }} />
                {row.posted && <small>{row.posted}</small>}
                <small>
                  {t('Last captured', '最近采集')} ·{' '}
                  {new Date(row.capturedAt).toLocaleString(data!.locale)}
                </small>
                <span className="push" />
                {row.seen === false && (
                  <button
                    className="sm ghost"
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        await call('comment.seen', { brand: workspace, id: row.watch, key: row.key })
                        retry((n) => n + 1)
                      })
                    }
                  >
                    <Check />
                    {t('Mark read', '标为已读')}
                  </button>
                )}
                {row.seen !== null && row.author && accountAutomated(account) && (
                  <button
                    className="sm ghost"
                    disabled={busy}
                    onClick={() =>
                      select({
                        watchId: row.watch,
                        account,
                        url: post.url,
                        commentKey: row.key,
                        author: row.author,
                        body: row.body,
                        engine: post.engine
                      })
                    }
                  >
                    <Reply />
                    {t('Reply', '回复')}
                  </button>
                )}
              </div>
              <p className="commentBody" dir="auto">
                {row.body}
              </p>
            </li>
          ))}
        </ul>
      )}
      {!failed && visible.length > limit && (
        <button className="sm ghost" onClick={() => show((n) => n + 25)}>
          {t('Show more', '显示更多')} ({visible.length - limit})
        </button>
      )}
      {reply && (
        <CommentReply
          target={reply}
          close={() => select(undefined)}
          refresh={() => retry((n) => n + 1)}
        />
      )}
    </section>
  )
}
