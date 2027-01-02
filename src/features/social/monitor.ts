import { z } from 'zod'
import { requireThat, Issue } from '../../main/runtime/core/storage'
import {
  task,
  document,
  tryDocument,
  elements,
  text,
  attr,
  labelOf,
  isComposerAddress,
  article,
  type PageTask
} from './page'
import { metrics, type Metrics } from './metrics'
import { readDouyinVideo } from './douyinPosts'
import { publicPlayer, playerSample, hotSample } from './douyin'
export { metrics, type Metrics } from './metrics'
export type Observation = {
  revision: string
  metrics: Metrics
  display?: Record<string, string>
  items: { topic: string; volume: string; views?: string; url?: string }[]
  comments: { author: string; body: string; posted: string; remoteId?: string }[]
  partial: boolean
}
export async function monitor(
  p: PageTask,
  kind: 'trend' | 'post' | 'account',
  report?: (step: 'locate' | 'collect') => void
) {
  const { run, site, decide } = p
  return task(p, kind, async (pageContextId, read, workflows) => {
    report?.('locate')
    let v = await read()
    const trend = kind === 'trend'
    const accountDiscovery = kind === 'account'
    const checkAddress = () =>
      requireThat(
        v.url === site.url ||
          (trend &&
            site.channel === 'weixin-official' &&
            isComposerAddress(site, v.url) &&
            new URL(v.url).pathname === '/cgi-bin/home') ||
          (accountDiscovery && !!site.channel && isComposerAddress(site, v.url)),
        'denied'
      )
    checkAddress()
    if (
      kind === 'post' &&
      site.channel === 'douyin' &&
      !site.workflowId &&
      /^https:\/\/www\.douyin\.com\/video\/\d+$/.test(v.url)
    ) {
      // A short loading shell can settle before the player appears. Keep
      // complete legacy article layouts on the existing wizard path.
      const nodes = v.dom?.truncated ? [] : tryDocument(v)
      const legacy = nodes.some(
        (e) =>
          e.tagName === 'article' ||
          attr(e, 'role') === 'article' ||
          ['video-detail', 'main-content-video_detail'].includes(attr(e, 'id'))
      )
      if (!legacy || nodes.some((e) => attr(e, 'data-e2e') === 'video-detail')) {
        report?.('collect')
        return readDouyinVideo(run, v, p.signal)
      }
    }
    // Reuse a verified saved DSphere workflow for recurring collections when configured.
    if (site.workflowId && workflows.some((w) => w.id === site.workflowId)) {
      await decide('Run the saved DSphere collection workflow for this watch', ['replay'], {
        url: site.url,
        workflowId: site.workflowId
      })
      const started = z
        .object({ executionId: z.string().optional(), status: z.string().optional() })
        .safeParse(await run('execution.run', { workflowId: site.workflowId }))
      if (started.success && started.data.executionId) {
        const waited = z
          .object({
            status: z.string(),
            rows: z.array(z.record(z.string(), z.unknown())).max(50).optional(),
            rowsTruncated: z.boolean().optional()
          })
          .safeParse(
            await run('execution.wait', {
              executionId: started.data.executionId,
              timeoutMs: 25000
            })
          )
        if (waited.success && waited.data.status === 'succeeded' && waited.data.rows?.length) {
          return parseCollectedRows(
            v.revision,
            {},
            {},
            kind,
            waited.data.rows,
            !!waited.data.rowsTruncated
          )
        }
      }
    }
    // A discovery page may default to recommendations. Only switch a known, local, read-only tab.
    if (trend && site.channel) {
      const tabs = (v.targets?.added || []).filter(
        (t) =>
          t.role === 'tab' &&
          !t.navigationUrl &&
          /^(?:trending(?: now| topics| hashtags)?|热门话题|热点榜|热搜榜|抖音热榜|热门|热榜)$/i.test(
            labelOf(t)
          ) &&
          !/disabled|submits-form/.test(t.state)
      )
      if (tabs.length === 1 && /unselected|not-selected|selected=false/.test(tabs[0].state)) {
        const tab = tabs[0]
        await decide('Show the trending list on the current discovery page', ['trends'], {
          url: site.url,
          label: labelOf(tab)
        })
        const opened = await run('page.action', {
          pageContextId,
          targetId: tab.id,
          action: 'click',
          expectedRevision: v.revision
        })
        requireThat(z.object({ success: z.literal(true) }).safeParse(opened).success, 'denied')
        await run('page.wait', { pageContextId, until: 'settled', timeoutMs: 5000 })
        v = await read()
      }
    }
    checkAddress()
    const elementsOnPage = v.dom?.truncated ? tryDocument(v) : document(v)
    const display: Record<string, string> = {}
    let counts: Metrics = {}
    if (!trend && !accountDiscovery) {
      if (site.channel === 'douyin' && publicPlayer(v.url) && v.dom?.content) {
        const parsed = playerSample(v.url, v.dom.content)
        counts = parsed.metrics
        Object.assign(display, parsed.display)
      } else if (site.channel === 'weixin-official' && site.listingAuthor && v.dom?.truncated) {
        // The public desktop article often ends before its footer. Its body is not a counter.
        // Only use the header to authorize an exact-link lookup in this account's listing.
        const roots = elementsOnPage.filter((n) => attr(n, 'id') === 'js_article')
        const headers =
          roots.length === 1 ? elements(roots[0]).filter((n) => attr(n, 'id') === 'meta_content') : []
        const authors =
          headers.length === 1 ? elements(headers[0]).filter((n) => attr(n, 'id') === 'js_name') : []
        requireThat(authors.length === 1 && text(authors[0]) === site.listingAuthor, 'denied')
        throw new Issue('post-metrics-unavailable')
      } else {
        counts = metrics(article(v, site), display)
      }
    }
    const hasData = Object.keys(counts).length + Object.keys(display).length
    const header = trend
      ? /Topic\s*Volume|(?:话题|热点|热搜)\s*(?:热度|热值|指数)/i
      : accountDiscovery
        ? /Title\s*URL|(?:标题|作品|笔记|文章)\s*(?:链接|地址|时间|点赞)/i
        : /Author\s*Comment\s*Time|(?:作者|昵称|用户)\s*(?:评论|留言)(?:内容)?\s*时间/i
    const visible = v.semanticText || ''
    const heading =
      /^(?:trending(?: now| topics| videos| hashtags)?|popular (?:topics|hashtags|videos)|热门(?:话题|视频|榜单)?|实时热点|热搜(?:榜)?|热点(?:榜|话题)?|抖音热榜|微信指数|热榜|小红书热榜)$/i
    if (trend && site.channel)
      requireThat(
        header.test(visible) ||
          (site.channel === 'douyin' && !!v.dom?.content && !!hotSample(v.dom.content)) ||
          elementsOnPage.some(
            (e) =>
              heading.test(text(e)) &&
              (['h1', 'h2', 'h3', 'h4', 'strong', 'th'].includes(e.tagName) ||
                attr(e, 'role') === 'heading' ||
                attr(e, 'aria-selected') === 'true')
          ),
        'unsupported'
      )
    const out: Observation = {
      revision: v.revision,
      metrics: counts,
      display,
      items: [],
      comments: [],
      partial: true
    }
    const chinese =
      !!site.channel &&
      (/话题\s*热度|作者\s*(评论|留言)|热榜|热搜|评论|留言|热门|作品|笔记|文章/.test(visible) ||
        elementsOnPage.some((e) =>
          ['热度', '评论', '作者', '热门话题', '留言', '作品管理', '笔记管理'].includes(text(e))
        ))
    const fields = chinese
      ? trend
        ? ['话题', '热度']
        : accountDiscovery
          ? ['标题', '链接', '点赞']
          : ['作者', '评论', '时间']
      : trend
        ? ['Topic', 'Volume']
        : accountDiscovery
          ? ['Title', 'URL', 'Likes']
          : ['Author', 'Comment', 'Time']
    await decide(
      'Read only the requested fields from this source using the DSphere collection wizard',
      ['collect'],
      { url: site.url, fields }
    )
    if (!trend && !accountDiscovery && counts.comments === 0) return { ...out, partial: false }
    const douyinHotAnchor =
      trend && site.channel === 'douyin' && v.dom?.content ? hotSample(v.dom.content) : undefined
    const sample =
      elementsOnPage.find(
        (n) =>
          text(n) &&
          (trend
            ? /^(?:hot-item|hot-title|trend-title|challenge-name|trending-topic)$/.test(
                attr(n, 'data-e2e')
              ) || /\b(?:hot-title|trend-title|hot-word)\b/.test(attr(n, 'class'))
            : accountDiscovery
              ? n.tagName === 'a' &&
                /\/(?:video|explore|posts|s)\//.test(attr(n, 'href')) &&
                text(n).length >= 2
              : /^comment-(?:level-\d+|text|content)$/.test(attr(n, 'data-e2e')) ||
                /\b(?:comment-content|comment-text|js_comment_content)\b/.test(attr(n, 'class')))
      ) ??
      elementsOnPage.find(
        (n) =>
          n.tagName === 'td' &&
          text(n) &&
          (!site.channel ||
            header.test(visible) ||
            elementsOnPage.some(
              (e) => e.tagName === 'table' && header.test(text(e)) && elements(e).includes(n)
            ))
      ) ??
      elementsOnPage.find((n) =>
        trend
          ? n.tagName === 'a' && /\/tags?\/|\/hashtag\/|\/hot\/|\/search\//.test(attr(n, 'href'))
          : accountDiscovery
            ? ['article', 'li'].includes(n.tagName) && text(n).length >= 4
            : !site.channel &&
              n.tagName === 'article' &&
              text(n) &&
              !elements(n).some((e) => attr(e, 'href') === site.profile)
      )
    // DSphere can omit a repeated table from the DOM. Only locate the first sample for the wizard.
    const headingMatch = header.exec(visible)
    const firstWord = headingMatch
      ? visible
          .slice(headingMatch.index + headingMatch[0].length)
          .trim()
          .match(/^[\p{L}]{2,6}/u)?.[0]
      : undefined
    const query = site.anchor || douyinHotAnchor || (sample ? text(sample).slice(0, 50) : firstWord)
    if (
      !query &&
      !hasData &&
      kind === 'post' &&
      site.channel === 'weixin-official' &&
      site.listingAuthor
    )
      throw new Issue('post-metrics-unavailable')
    requireThat(query || hasData, 'unsupported')
    if (!query) return out
    const found = z
      .object({
        revision: z.string(),
        matches: z.array(z.object({ target: z.object({ id: z.string() }) }))
      })
      .parse(await run('page.find', { pageContextId, query, includeText: true, limit: 1 }))
    if (!found.matches.length && !trend && !accountDiscovery && hasData) return out
    requireThat(found.matches.length, 'unsupported')
    if (site.channel && found.revision !== v.revision) {
      const current = await read()
      requireThat(current.revision === found.revision && current.url === v.url, 'stale')
      if (!trend && !accountDiscovery) article(current, site)
    }
    const region = {
      pageContextId,
      targetId: found.matches[0].target.id,
      targetRevision: found.revision
    }
    report?.('collect')
    let raw = await run('wizard.collect', {
      region,
      records: chinese
        ? trend
          ? '热门话题'
          : accountDiscovery
            ? '此账号发布的近期内容列表'
            : '这篇内容下的评论'
        : trend
          ? 'Trending topics'
          : accountDiscovery
            ? 'Recent posts published by this account'
            : 'Comments on this post',
      fields: fields.map((name) => ({ name })),
      maxRecords: 20,
      waitMs: 30000
    })
    const outcome = z
      .object({
        outcome: z.string(),
        wizardId: z.string().optional(),
        wizardToken: z.string().optional(),
        expectedRevision: z.string().optional(),
        choiceId: z.string().optional(),
        options: z.array(z.object({ id: z.string(), label: z.string().optional() })).optional(),
        executionId: z.string().optional()
      })
      .parse(raw)
    if (
      outcome.outcome === 'stopped' &&
      outcome.wizardId &&
      outcome.wizardToken &&
      outcome.choiceId &&
      outcome.options?.length
    ) {
      const optChoices = outcome.options.slice(0, 6).map((o) => 'option:' + o.id)
      const picked = await decide('Choose the matching collection wizard option or stop', optChoices, {
        url: site.url,
        options: outcome.options.slice(0, 6)
      })
      const chosenId = picked.replace(/^option:/, '')
      raw = await run('wizard.choose', {
        wizardId: outcome.wizardId,
        wizardToken: outcome.wizardToken,
        ...(outcome.expectedRevision ? { expectedRevision: outcome.expectedRevision } : {}),
        choiceId: outcome.choiceId,
        optionIds: [chosenId]
      })
    } else if (outcome.outcome === 'stopped' && outcome.wizardId) {
      await run('wizard.cancel', { wizardId: outcome.wizardId, wizardToken: outcome.wizardToken })
    }
    const postChoice = z
      .object({ outcome: z.string().optional(), executionId: z.string().optional() })
      .safeParse(raw)
    const execId = postChoice.success ? postChoice.data.executionId : outcome.executionId
    if ((postChoice.success ? postChoice.data.outcome : outcome.outcome) === 'running' && execId) {
      const next = z
        .object({
          status: z.string(),
          rows: z.array(z.unknown()).optional(),
          rowsTruncated: z.boolean().optional()
        })
        .parse(await run('execution.wait', { executionId: execId, timeoutMs: 20000 }))
      if (next.status === 'succeeded') raw = { ...next, outcome: 'completed' }
      else if (['running', 'paused'].includes(next.status))
        await run('execution.stop', { executionId: execId })
    }
    const result = z
      .object({
        outcome: z.literal('completed'),
        rows: z.array(z.record(z.string(), z.unknown())).max(50),
        rowsTruncated: z.boolean().optional(),
        missingFields: z.array(z.unknown()).optional()
      })
      .safeParse(raw)
    if (!result.success) {
      if (!trend && !accountDiscovery && hasData) return out
      throw new Issue('connection')
    }
    const parsed = parseCollectedRows(
      v.revision,
      counts,
      display,
      kind,
      kind === 'post' ? result.data.rows.slice(0, 20) : result.data.rows,
      (kind === 'post' && result.data.rows.length > 20) ||
        !!result.data.rowsTruncated ||
        !!result.data.missingFields?.length
    )
    const n = trend || accountDiscovery ? parsed.items.length : parsed.comments.length
    requireThat(n || hasData, 'connection')
    if (site.accountId)
      await run('site.knowledge.record', {
        pageContextId,
        entries: [{ kind: 'reading', method: 'wizard-collect', fields }]
      }).catch(() => {})
    return parsed
  })
}
function parseCollectedRows(
  revision: string,
  counts: Metrics,
  display: Record<string, string>,
  kind: 'trend' | 'post' | 'account',
  rows: Record<string, unknown>[],
  truncated: boolean
): Observation {
  const out: Observation = {
    revision,
    metrics: counts,
    display,
    items: [],
    comments: [],
    partial: true
  }
  const value = (x: unknown) =>
    typeof x === 'string' || typeof x === 'number' ? String(x).trim().slice(0, 4000) : ''
  for (const row of rows) {
    if (kind === 'trend' && value(row.Topic ?? row.话题 ?? row.热点))
      out.items.push({
        topic: value(row.Topic ?? row.话题 ?? row.热点),
        volume: value(row.Volume ?? row.热度)
      })
    if (kind === 'account' && value(row.Title ?? row.标题 ?? row.URL ?? row.链接))
      out.items.push({
        topic: value(row.Title ?? row.标题) || value(row.URL ?? row.链接),
        volume: value(row.Likes ?? row.点赞),
        url: value(row.URL ?? row.链接) || undefined
      })
    if (kind === 'post' && value(row.Comment ?? row.评论 ?? row.留言)) {
      const remoteId = value(row.Id ?? row.id ?? row.commentId)
      out.comments.push({
        author: value(row.Author ?? row.作者 ?? row.昵称),
        body: value(row.Comment ?? row.评论 ?? row.留言),
        posted: value(row.Time ?? row.时间),
        ...(remoteId ? { remoteId } : {})
      })
    }
  }
  const n = kind === 'post' ? out.comments.length : out.items.length
  out.partial =
    truncated ||
    n !== rows.length ||
    n === 20 ||
    (kind === 'post' && (counts.comments === undefined || counts.comments > n))
  return out
}
