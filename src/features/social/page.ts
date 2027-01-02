import { channelFor } from '../../shared/channels'
import { readRoutes } from '../../shared/sources'
import { z } from 'zod'
import { parse, type DefaultTreeAdapterMap } from 'parse5'
import { Issue, requireThat } from '../../main/runtime/core/storage'
import type { Invoke } from './ports'
import type { Decide } from './engine'
import type { JobStep } from '../../shared/types'
import {
  PAGE_FRESHNESS_TTL_MS,
  clearPageFreshness,
  findReusablePage,
  needsReactiveReload,
  recordPageLoaded,
  reloadReusedPage,
  shouldReloadReusedPage,
  type ReloadPolicy
} from './pageReuse'

export type Site = {
  channel?: string
  origin: string
  accountId?: string
  handle: string
  profile: string
  url: string
  readOnly?: string
  listingAuthor?: string
  anchor?: string
  workflowId?: string
}
export type PageTask = {
  site: Site
  decide: Decide
  run: Invoke
  signal?: AbortSignal
  onProgress?: (step: JobStep) => void
  startPreview?: (tab: string, allowed: (url: string) => boolean) => (success: boolean) => Promise<void>
  authWaitMs?: number
  authPollMs?: number
}
export const target = z.object({
  id: z.string(),
  placeholder: z.string().optional(),
  fieldLabel: z.string().optional(),
  label: z.string().optional().default(''),
  role: z.string().optional(),
  state: z.string().optional().default(''),
  navigationUrl: z.string().optional(),
  capabilities: z.array(z.string()).optional()
})
export const view = z.object({
  semanticText: z.string().optional(),
  pageContextId: z.string().min(1),
  revision: z.string().min(1),
  url: z.string(),
  accountId: z.string().optional(),
  accountSite: z.string().optional(),
  rendered: z.boolean().optional(),
  documentStatus: z.number().int().optional(),
  authentication: z.object({ status: z.string(), waitingOn: z.string().optional() }).optional(),
  targets: z.object({ added: z.array(target).default([]) }).optional(),
  dom: z.object({ content: z.string(), truncated: z.boolean().optional() }).optional()
})
export type View = z.infer<typeof view>
export type Element = DefaultTreeAdapterMap['element']
export function elements(n: DefaultTreeAdapterMap['node']): Element[] {
  return [...('tagName' in n ? [n] : []), ...('childNodes' in n ? n.childNodes.flatMap(elements) : [])]
}
export function text(n: DefaultTreeAdapterMap['node']): string {
  if ('value' in n) return n.value
  return 'childNodes' in n ? n.childNodes.map(text).join(' ').replace(/\s+/g, ' ').trim() : ''
}
export function attr(n: Element, k: string) {
  return n.attrs.find((a) => a.name === k)?.value ?? ''
}
export function document(v: View) {
  requireThat(v.dom?.content && !v.dom.truncated, 'unsupported')
  return elements(parse(v.dom.content))
}
export function tryDocument(v: View): Element[] {
  if (!v.dom?.content) return []
  try {
    return elements(parse(v.dom.content))
  } catch {
    return []
  }
}
export function isAuthWall(v: View, site: Site): boolean {
  if (v.authentication && v.authentication.status !== 'no-wall') return true
  try {
    const u = new URL(v.url)
    if (
      /\/(cgi-bin\/login\w*|login\w*|signin|sign-in|passport|oauth|auth\/login|account\/login)(\/|$|\?)/i.test(
        u.pathname
      ) ||
      /^(passport|login|accounts)\./i.test(u.hostname)
    ) {
      return true
    }
    if (
      site.channel === 'weixin-official' &&
      u.origin === 'https://mp.weixin.qq.com' &&
      u.pathname === '/'
    ) {
      const sample = (v.semanticText || '') + ' ' + (v.dom?.content || '')
      const hasLoginCue = /微信扫一扫|扫描二维码|扫码登录|账号登录|立即登录|请使用微信扫码|login/i.test(
        sample
      )
      const hasStudioCue = /写新图文|新的创作|草稿箱|发表记录|内容管理|新建图文/i.test(sample)
      if (hasLoginCue && !hasStudioCue) return true
    }
  } catch {
    return false
  }
  return false
}
function sleepAbortable(ms: number, signal?: AbortSignal) {
  if (ms <= 0) return Promise.resolve()
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(new Issue('canceled'))
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(new Issue('canceled'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}
function safe(v: View, site: Site, allowAuthWall = false) {
  requireThat(v.rendered !== false, 'denied')
  if (v.authentication && v.authentication.status !== 'no-wall') {
    if (allowAuthWall) return v
    throw new Issue('needs-auth')
  }
  if (allowAuthWall && isAuthWall(v, site)) return v
  const url = new URL(v.url)
  requireThat(
    [site.origin, new URL(site.url).origin].includes(url.origin) && !url.username && !url.password,
    'denied'
  )
  return v
}
export type WorkflowSummary = { id: string; name?: string }
function extractWorkflows(raw: unknown): WorkflowSummary[] {
  const parsed = z
    .object({
      workflows: z
        .array(z.object({ id: z.string(), name: z.string().optional() }).passthrough())
        .optional(),
      items: z.array(z.object({ id: z.string(), name: z.string().optional() }).passthrough()).optional()
    })
    .safeParse(raw)
  if (!parsed.success) return []
  return parsed.data.workflows ?? parsed.data.items ?? []
}
export async function task<T>(
  {
    site,
    run,
    decide,
    signal,
    onProgress,
    startPreview,
    authWaitMs = 600_000,
    authPollMs = 3000
  }: PageTask,
  kind: 'publish' | 'draft' | 'trend' | 'post' | 'verify' | 'account' | 'reply',
  action: (page: string, read: () => Promise<View>, workflows: WorkflowSummary[]) => Promise<T>
) {
  const waitForAuth = kind === 'publish' || kind === 'draft'
  const emit = (key: string, label: string, status: JobStep['status'], detail?: string) => {
    onProgress?.({ key, label, status, detail, at: Date.now() })
  }
  if (site.channel) {
    const profile = channelFor(site.channel)
    const testSite =
      new URL(site.origin).hostname === '127.0.0.1' &&
      new URL(site.url).origin === site.origin &&
      !site.accountId
    const feedOrigin = profile?.feed ? new URL(profile.feed).origin : profile?.origin
    requireThat(
      profile &&
        (testSite ||
          (!profile.manual &&
            site.origin === profile.origin &&
            (kind === 'publish' || kind === 'draft'
              ? site.url === profile.compose
              : kind === 'trend'
                ? site.url === profile.origin + profile.trend
                : kind === 'account'
                  ? site.url === (profile.feed || profile.origin + site.profile) ||
                    new URL(site.url).origin === feedOrigin
                  : postPath(site, site.url)))),
      'unsupported'
    )
  }
  const collect = kind === 'trend' || kind === 'post' || kind === 'account'
  const operation =
    kind === 'publish'
      ? 'Prepare and publish the approved public post once and verify its address'
      : kind === 'draft'
        ? 'Prepare and save the approved draft in the creator studio without publishing'
        : kind === 'verify'
          ? 'Read this post and verify the approved text and author'
          : kind === 'reply'
            ? 'Post one approved reply on this verified thread'
            : kind === 'trend'
              ? 'Collect up to 50 trending topics with volume'
              : kind === 'account'
                ? 'Sync recent published posts and URLs for this account'
                : 'Read this post’s engagement metrics and up to 50 visible comments with author and time'
  const steps = ['Check destination and account', operation]
  emit('open', 'Open creator page in DSphere Browser', 'running', site.url)
  await decide(operation, ['open'], { url: site.url, account: site.handle })
  const listed = await run('workflows.list', { query: 'FreeSocial ' + kind, pageSize: 10 }).catch(
    () => ({})
  )
  const workflows = extractWorkflows(listed)
  if (site.accountId) await run('browser.sessions.list', { site: site.origin })
  const preview = kind === 'account' || kind === 'post' ? startPreview : undefined
  const taskDescription =
    operation + ' in FreeSocial at ' + site.url + '. Stop if sign-in or verification is required.'
  const fastMode = kind === 'reply' || (kind === 'post' && site.channel === 'douyin' && !site.workflowId)
  const allowed = (url: string) => (kind === 'post' ? url === site.url : isListingAddress(site, url))
  const reusableUrl = (url: string) => {
    if (url === site.url) return true
    if (kind === 'account') return isListingAddress(site, url)
    if (kind === 'trend' && site.channel === 'weixin-official') {
      return isComposerAddress(site, url) && new URL(url).pathname === '/cgi-bin/home'
    }
    return false
  }

  let raw: unknown
  let reused = false
  let reusedObserved: View | undefined
  const reloadPolicy: ReloadPolicy =
    kind === 'post' || kind === 'trend'
      ? { mode: 'ttl', ttlMs: PAGE_FRESHNESS_TTL_MS.post }
      : kind === 'account'
        ? { mode: 'ttl', ttlMs: PAGE_FRESHNESS_TTL_MS.account }
        : { mode: 'never' }
  const candidate = await findReusablePage(run, {
    accountId: site.accountId,
    matchUrl: reusableUrl
  })
  if (candidate) {
    let reloaded = false
    if (shouldReloadReusedPage(candidate.pageContextId, candidate.url, reloadPolicy)) {
      reloaded = await reloadReusedPage(
        run,
        candidate.pageContextId,
        taskDescription,
        candidate.url,
        fastMode
      )
    }
    const observeCandidate = async () =>
      view.safeParse(
        await run('page.observe', {
          pageContextId: candidate.pageContextId,
          observationMode: 'dom'
        }).catch(() => null)
      )
    let probe = await observeCandidate()
    const probeAuthWall = probe.success ? !waitForAuth && isAuthWall(probe.data, site) : false
    // Reactive reload if the warm tab is stale, errored (HTTP >= 400 / unrendered), or hit a stale auth wall.
    if (!reloaded && (!probe.success || needsReactiveReload(probe.data, probeAuthWall))) {
      reloaded = await reloadReusedPage(
        run,
        candidate.pageContextId,
        taskDescription,
        candidate.url,
        fastMode
      )
      if (reloaded) probe = await observeCandidate()
    }
    if (
      probe.success &&
      probe.data.pageContextId === candidate.pageContextId &&
      probe.data.rendered !== false &&
      !(typeof probe.data.documentStatus === 'number' && probe.data.documentStatus >= 400) &&
      reusableUrl(probe.data.url) &&
      (site.accountId
        ? probe.data.accountId === site.accountId && probe.data.accountSite === 'own'
        : !probe.data.accountId && probe.data.accountSite !== 'other') &&
      (waitForAuth || !isAuthWall(probe.data, site))
    ) {
      reused = true
      reusedObserved = probe.data
      raw = probe.data
    }
  }
  if (!reused) {
    raw = await run('page.open', {
      url: site.url,
      ...(site.accountId
        ? { accountId: site.accountId }
        : preview || kind === 'reply'
          ? { sessionGroup: 'default' }
          : {}),
      taskDescription,
      ...(fastMode ? { taskSpeed: 'fast' } : {}),
      taskKind: collect ? 'collection' : 'browser',
      taskMode: 'continue',
      taskSteps: steps,
      recording: 'continue-without-recording',
      ...(preview ? {} : { waitUntil: 'settled' })
    })
  }
  const { pageContextId } = z.object({ pageContextId: z.string() }).parse(raw)
  if (!reused) {
    const parsedOpen = view.partial().safeParse(raw)
    recordPageLoaded(
      pageContextId,
      parsedOpen.success && parsedOpen.data.url ? parsedOpen.data.url : site.url,
      parsedOpen.success ? parsedOpen.data.revision : undefined
    )
  }
  let finishPreview: ReturnType<NonNullable<PageTask['startPreview']>> | undefined
  let step = 0,
    passed = false,
    keepTab = true
  const report = async (status: string) => {
    const title = steps[step++]
    if (reused) return
    await run('agent.work.step', { pageContextId, step: title, status })
  }
  const awaitSignIn = async (initial: View): Promise<View> => {
    if (!waitForAuth) return initial
    let current = initial
    if (!isAuthWall(current, site)) return current
    keepTab = true
    emit('auth-wait', 'Waiting for sign-in in DSphere Browser', 'waiting-auth', current.url)
    const deadline = Date.now() + authWaitMs
    while (isAuthWall(current, site)) {
      if (signal?.aborted) throw new Issue('canceled')
      const remaining = deadline - Date.now()
      if (remaining <= 0) {
        emit(
          'auth-wait',
          'Sign-in wait timed out — tab left open in DSphere Browser',
          'failed',
          current.url
        )
        throw new Issue('needs-auth')
      }
      const started = Date.now()
      const waitReply = (await run('page.wait', {
        pageContextId,
        until: 'authentication-cleared',
        timeoutMs: Math.min(25000, Math.max(1000, remaining))
      }).catch(() => ({}))) as Record<string, unknown> | undefined
      if (signal?.aborted) throw new Issue('canceled')
      const elapsed = Date.now() - started
      current = safe(
        view.parse(await run('page.observe', { pageContextId, observationMode: 'dom' })),
        site,
        true
      )
      if (!isAuthWall(current, site)) break
      const hasWaitStatus =
        !!waitReply &&
        typeof waitReply === 'object' &&
        ('timedOut' in waitReply || 'matched' in waitReply || 'status' in waitReply)
      if (!hasWaitStatus && elapsed < 200) {
        emit('auth-wait', 'Waiting for sign-in in DSphere Browser', 'waiting-auth', current.url)
        throw new Issue('needs-auth')
      }
      if (elapsed < 1000) {
        await sleepAbortable(Math.min(authPollMs, Math.max(0, deadline - Date.now())), signal)
      }
    }
    emit('auth-wait', 'Sign-in completed — continuing automatically', 'done', current.url)
    return current
  }
  try {
    const read = async () => {
      let observed = safe(
        view.parse(await run('page.observe', { pageContextId, observationMode: 'dom' })),
        site,
        waitForAuth
      )
      observed = await awaitSignIn(observed)
      if (preview) {
        requireThat(!isAuthWall(observed, site), 'needs-auth')
        requireThat(
          allowed(observed.url) &&
            (site.accountId || (!observed.accountId && observed.accountSite !== 'other')),
          'denied'
        )
      }
      requireThat(
        observed.pageContextId === pageContextId &&
          (!observed.accountId || !site.accountId || observed.accountId === site.accountId) &&
          (!observed.accountSite || !site.accountId || observed.accountSite === 'own'),
        'denied'
      )
      return observed
    }
    let listing: View | undefined
    if (preview) {
      // Keep the live frame stream on the approved listing, including while the tab settles.
      const receipt = view
        .pick({ accountId: true, accountSite: true, url: true, authentication: true })
        .partial()
        .parse(raw)
      if (
        site.accountId
          ? receipt.accountId !== site.accountId || receipt.accountSite !== 'own'
          : !!receipt.accountId || receipt.accountSite === 'other'
      ) {
        keepTab = false
        throw new Issue('denied')
      }
      requireThat(!receipt.authentication || receipt.authentication.status === 'no-wall', 'needs-auth')
      requireThat(!receipt.url || receipt.url === 'about:blank' || allowed(receipt.url), 'denied')
      finishPreview = preview(pageContextId, allowed)
      if (reused && reusedObserved) {
        listing = reusedObserved
      } else {
        const settled = await run('page.wait', { pageContextId, until: 'settled', timeoutMs: 15000 })
        const wait = z.object({ pageContextId: z.string() }).safeParse(settled)
        if (wait.success) requireThat(wait.data.pageContextId === pageContextId, 'stale')
        signal?.throwIfAborted()
        listing = await read()
      }
      emit('open', 'Creator page ready', 'done', listing.url)
    } else {
      let opened = safe(view.parse(raw), site, waitForAuth)
      opened = await awaitSignIn(opened)
      if (site.accountId && (opened.accountId !== site.accountId || opened.accountSite !== 'own')) {
        keepTab = false
        throw new Issue('denied')
      }
      requireThat(
        opened.url === site.url ||
          (!!site.channel &&
            isComposerAddress(site, opened.url) &&
            (kind === 'publish' ||
              kind === 'draft' ||
              kind === 'account' ||
              (kind === 'trend' && site.channel === 'weixin-official'))),
        'denied'
      )
      if (kind === 'reply' && startPreview) {
        requireThat(!isAuthWall(opened, site), 'needs-auth')
        if (!site.accountId && (opened.accountId || opened.accountSite === 'other')) {
          keepTab = false
          throw new Issue('denied')
        }
        requireThat(opened.pageContextId === pageContextId, 'denied')
        finishPreview = startPreview(pageContextId, (url) => url === site.url)
      }
      if (reused && reusedObserved) listing = reusedObserved
      emit('open', 'Creator page ready', 'done', opened.url)
    }
    await report('succeeded')
    const result = await action(
      pageContextId,
      async () => {
        if (!listing) return read()
        const first = listing
        listing = undefined
        return first
      },
      workflows
    )
    await report('succeeded')
    passed = true
    return result
  } finally {
    await finishPreview?.(passed).catch(() => {})
    while (step < steps.length) await report('failed').catch(() => {})
    try {
      if (!keepTab) clearPageFreshness(pageContextId)
      await run('agent.work.finish', {
        pageContextId,
        status: passed ? 'succeeded' : 'failed',
        ...(!passed ? { reason: 'other' } : {}),
        keep: keepTab ? [pageContextId] : []
      })
    } catch (error) {
      // A cleanup refusal is already traced. Preserve the operation's original failure.
      // Once the read and both work steps succeeded, losing the cleanup
      // acknowledgement must not discard a post snapshot or replay its open.
      if (passed && !reused && kind !== 'post') throw error
    }
  }
}
function isListingAddress(site: Site, raw: string) {
  if (raw === site.url) return true
  if (!site.channel || !isComposerAddress(site, raw)) return false
  const path = new URL(raw).pathname.replace(/\/$/, '')
  return site.channel === 'weixin-official'
    ? path === '/cgi-bin/home'
    : path === new URL(site.url).pathname.replace(/\/$/, '')
}
export function isComposerAddress(site: Site, raw: string) {
  const url = new URL(raw),
    initial = new URL(site.url)
  if (url.origin !== initial.origin || url.username || url.password) return false
  if (url.href === initial.href) return true
  if (site.channel === 'weixin-official')
    return /^\/cgi-bin\/(home|appmsg|appmsg_edit|operate_appmsg|appmsgtask)$/.test(url.pathname)
  if (site.channel === 'douyin')
    return /^\/creator-micro\/content\/(upload|publish|manage)\/?$/.test(url.pathname)
  if (site.channel === 'xiaohongshu')
    return /^\/(publish\/publish|new\/note-manager)\/?$/.test(url.pathname)
  if (site.channel === 'tiktok') return /^\/tiktokstudio\/(upload|content)\/?$/.test(url.pathname)
  return url.pathname === initial.pathname && !!site.channel
}
export function authorLink(e: Element, site: Site) {
  if (e.tagName !== 'a' || !attr(e, 'href')) return false
  try {
    const u = new URL(attr(e, 'href'), site.origin)
    if (u.origin !== site.origin || u.username || u.password) return false
    if (site.channel === 'weixin-official')
      return (
        u.pathname === '/mp/profile_ext' && u.searchParams.get('__biz') === site.handle.replace(/^@/, '')
      )
    return u.pathname.replace(/\/$/, '') === site.profile
  } catch {
    return false
  }
}
export function channelIdentity(e: Element, site: Site) {
  if (!site.channel) return false
  const handle = site.handle.replace(/^@/, '')
  return ['@' + handle, '微信号：' + handle, '抖音号：' + handle, '小红书号：' + handle].includes(
    text(e).replace(/\s+/g, '')
  )
}
export function labelOf(t: z.infer<typeof target>) {
  return t.label || t.fieldLabel || t.placeholder || ''
}
export function postPath(site: Site, url: string) {
  const u = new URL(url)
  if (site.channel) {
    const c = channelFor(site.channel)
    if (
      !c ||
      u.username ||
      u.password ||
      u.origin !== site.origin ||
      u.hash ||
      u.search ||
      !c.permalink.test(u.pathname)
    )
      return false
    if (url !== u.href || /[?#]/.test(url) || url.includes('\\')) return false
    return (
      !['tiktok', 'x', 'facebook'].includes(site.channel) || u.pathname.startsWith(site.profile + '/')
    )
  }
  if (site.readOnly) {
    const rule = readRoutes[site.readOnly]
    return (
      !!rule &&
      u.origin === site.origin &&
      !u.username &&
      !u.password &&
      !u.hash &&
      rule.post.test(u.pathname + u.search) &&
      (!['facebook', 'threads', 'tiktok'].includes(site.readOnly) ||
        u.pathname.startsWith(site.profile + '/'))
    )
  }
  return (
    u.origin === site.origin &&
    !u.username &&
    !u.password &&
    !u.search &&
    !u.hash &&
    u.pathname.startsWith(site.profile + '/') &&
    (site.profile.startsWith('/@') ? /^\d+$/ : /^post\/[A-Za-z0-9]+$/).test(
      u.pathname.slice(site.profile.length + 1)
    )
  )
}
function byline(nodes: Element[], site: Site) {
  if (!site.channel) return nodes.some((e) => authorLink(e, site))
  const links = nodes.filter((e) => {
    if (e.tagName !== 'a' || !attr(e, 'href')) return false
    try {
      const url = new URL(attr(e, 'href'), site.origin)
      return (
        url.origin === site.origin &&
        url.pathname.startsWith(channelFor(site.channel!)!.profile.split('?')[0])
      )
    } catch {
      return false
    }
  })
  const first = links.find((e) => attr(e, 'rel') === 'author') ?? links[0]
  return !!first && authorLink(first, site)
}
function withoutReplies(root: Element): Element {
  return {
    ...root,
    childNodes: root.childNodes.flatMap<DefaultTreeAdapterMap['childNode']>((n) => {
      if (!('tagName' in n)) return [n]
      if (
        ['article', 'blockquote', 'script', 'style', 'template'].includes(n.tagName) ||
        attr(n, 'role') === 'article' ||
        /^(?:comment-list|comment-item|comment-level-\d+)$/.test(attr(n, 'data-e2e')) ||
        /\b(?:comment-list|comment-item|quoted-post)\b/.test(attr(n, 'class'))
      )
        return []
      return [withoutReplies(n)]
    })
  }
}
export function article(v: View, s: Site, body?: string, media = 0, title?: string) {
  requireThat(postPath(s, v.url), 'denied')
  const all = document(v)
  const articles = all.filter((n) => n.tagName === 'article' || attr(n, 'role') === 'article')
  const details = all.filter(
    (n) =>
      ['js_article', 'noteContainer', 'video-detail', 'main-content-video_detail'].includes(
        attr(n, 'id')
      ) || ['browse-video', 'video-detail', 'note-detail'].includes(attr(n, 'data-e2e'))
  )
  // Nested replies, quoted posts and mentions cannot establish the original author or counts.
  const roots = (details.length ? details : articles)
    .filter((n) => {
      let parent = n.parentNode
      while (parent && 'tagName' in parent) {
        if (articles.includes(parent)) return false
        parent = parent.parentNode
      }
      return true
    })
    .map((n) => withoutReplies(n))
  const matches = roots.filter((n) => {
    const nodes = elements(n)
    const exact = (value: string) => nodes.some((e) => text(e) === value.trim().replace(/\s+/g, ' '))
    return (
      (byline(nodes, s) ||
        (s.channel === 'weixin-official' &&
          nodes.some(
            (e) =>
              ['js_name', 'js_account'].includes(attr(e, 'id')) &&
              (channelIdentity(e, s) ||
                (!!s.listingAuthor && attr(e, 'id') === 'js_name' && text(e) === s.listingAuthor))
          ))) &&
      (!body || exact(body)) &&
      (!title || exact(title))
    )
  })
  requireThat(matches.length === 1, 'denied')
  if (media) {
    const evidence = elements(matches[0]).filter(
      (e) =>
        e.tagName === 'video' ||
        (e.tagName === 'img' && !/avatar|emoji|profile/i.test(attr(e, 'class') + ' ' + attr(e, 'src')))
    )
    requireThat(evidence.length === media, 'unexpected')
    if (s.channel) {
      const format = channelFor(s.channel)?.media
      if (format === 'video') requireThat(evidence[0]?.tagName === 'video', 'unexpected')
      if (format === 'photos' || format === 'cover')
        requireThat(
          evidence.every((e) => e.tagName === 'img'),
          'unexpected'
        )
    }
  }
  return matches[0]
}
