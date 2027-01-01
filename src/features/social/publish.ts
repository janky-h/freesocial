import { z } from 'zod'
import { channelFor } from '../../shared/channels'
import { requireThat } from '../../main/runtime/core/storage'
import {
  task,
  document,
  tryDocument,
  elements,
  text,
  attr,
  labelOf,
  authorLink,
  channelIdentity,
  isComposerAddress,
  postPath,
  article,
  type PageTask,
  type Site,
  type View,
  type target
} from './page'
function composer(v: View, s: Site, phase: string, mode: 'publish' | 'draft' = 'publish') {
  requireThat(isComposerAddress(s, v.url), 'denied')
  const truncated = !!v.dom?.truncated
  const nodes = truncated ? tryDocument(v) : document(v)
  const navigation = nodes.filter(
    (n) =>
      ['nav', 'header', 'aside'].includes(n.tagName) ||
      ['navigation', 'banner'].includes(attr(n, 'role'))
  )
  const handle = s.handle.replace(/^@/, '')
  const semanticIdentity =
    truncated &&
    !!v.semanticText &&
    (v.semanticText.includes('@' + handle) ||
      v.semanticText.includes('微信号：' + handle) ||
      v.semanticText.includes('抖音号：' + handle) ||
      v.semanticText.includes('小红书号：' + handle))
  requireThat(
    semanticIdentity ||
      navigation.some((n) =>
        elements(n).some(
          (e) =>
            channelIdentity(e, s) ||
            (authorLink(e, s) &&
              /^(my profile|profile|view profile|个人资料|我的主页|我的个人资料|个人主页|我的账号|个人中心)$/i.test(
                attr(e, 'aria-label') || text(e)
              ))
        )
      ),
    'denied'
  )
  if (phase === 'start' || (phase === 'attach' && s.channel) || mode === 'draft')
    return v.targets?.added || []
  if (truncated) {
    const visibleText = v.semanticText || ''
    requireThat(
      !/(only me|仅自己可见|私密|好友可见)/i.test(visibleText) &&
        /(public|everyone|anyone|公开|所有人|所有人可见|公开可见)/i.test(visibleText),
      'denied'
    )
    return v.targets?.added || []
  }
  const areas = nodes.filter(
    (n) =>
      n.tagName === 'form' ||
      attr(n, 'role') === 'dialog' ||
      /\b(compose-form|creator-editor|publish-form|editor-area|editor-container)\b/.test(
        attr(n, 'class')
      )
  )
  const valid = areas.filter((n) => {
    const children = elements(n)
    const editable = children.some(
      (e) =>
        e.tagName === 'textarea' ||
        attr(e, 'contenteditable') === 'true' ||
        attr(e, 'role') === 'textbox'
    )
    if (!editable) return false
    const visible = children
      .filter((e) => e.tagName !== 'option' || e.attrs.some((a) => a.name === 'selected'))
      .filter((e) => attr(e, 'aria-selected') !== 'false' && attr(e, 'aria-checked') !== 'false')
    const visibility = visible
      .filter((e) => {
        let current: typeof e | undefined = e
        while (current) {
          if (
            ['textarea', 'input'].includes(current.tagName) ||
            attr(current, 'role') === 'textbox' ||
            attr(current, 'contenteditable') === 'true' ||
            attr(current, 'aria-hidden') === 'true' ||
            current.attrs.some((a) => a.name === 'hidden')
          )
            return false
          current =
            current.parentNode && 'tagName' in current.parentNode ? current.parentNode : undefined
        }
        return true
      })
      .flatMap((e) => [attr(e, 'aria-label'), attr(e, 'title'), text(e)])
    return (
      visibility.some((t) =>
        /^(public|everyone|anyone|公开|所有人|所有人可见|公开可见|所有用户|public post|public: visible for all)$/i.test(
          t
        )
      ) && !visibility.some((t) => /^(only me|friends|private|仅自己可见|好友可见|私密)$/i.test(t))
    )
  })
  requireThat(
    valid.length === 1 || (valid.length > 1 && valid.every((e) => elements(valid[0]).includes(e))),
    'denied'
  )
  return v.targets?.added || []
}
export async function verify(p: PageTask, body: string, media = 0, title?: string) {
  return task(p, 'verify', async (_, read) => {
    const v = await read()
    requireThat(v.url === p.site.url, 'denied')
    article(v, p.site, body, media, title)
    return { url: v.url, revision: v.revision }
  })
}
export async function publish(
  p: PageTask,
  body: string,
  commit: () => Promise<string>,
  uploads?: () => Promise<string[]>,
  mediaTypes: string[] = [],
  title?: string,
  mode: 'publish' | 'draft' = 'publish'
) {
  const { site, decide, run, onProgress } = p
  const emit = (key: string, label: string, status: 'running' | 'done' | 'failed', detail?: string) => {
    onProgress?.({ key, label, status, detail, at: Date.now() })
  }
  const channel = channelFor(site.channel || '')
  requireThat(!site.readOnly, 'unsupported')
  if (mode === 'draft') requireThat(channel?.draft, 'unsupported')
  const outcome = await task(p, mode, async (pageContextId, read) => {
    let v = await read()
    const controls = async (
      action: 'start' | 'attach' | 'compose' | 'submit' | 'draft' | 'title',
      purpose: string,
      filter: (t: z.infer<typeof target>) => boolean
    ) => {
      const candidates = composer(v, site, action, mode)
        .filter((t) => filter(t) && !t.state.includes('disabled'))
        .slice(0, 8)
      requireThat(candidates.length >= 1, 'unsupported')
      if (candidates.length === 1) {
        const choice = await decide(purpose, [action], {
          url: site.url,
          account: site.handle,
          audience: mode === 'draft' ? 'Draft' : 'Public',
          controls: candidates.map((x) => ({
            action,
            target: x.id,
            label: labelOf(x).slice(0, 100),
            role: x.role
          }))
        })
        requireThat(choice === action, 'denied')
        return { targetId: candidates[0].id, expectedRevision: v.revision, pageContextId }
      }
      const options = candidates.map((x) => 'target:' + x.id)
      const choice = await decide(purpose, options, {
        url: site.url,
        account: site.handle,
        audience: mode === 'draft' ? 'Draft' : 'Public',
        controls: candidates.map((x) => ({
          choice: 'target:' + x.id,
          label: labelOf(x).slice(0, 100),
          role: x.role
        }))
      })
      const picked = candidates.find((x) => 'target:' + x.id === choice)
      requireThat(picked, 'denied')
      return { targetId: picked.id, expectedRevision: v.revision, pageContextId }
    }
    const authoring = (t: z.infer<typeof target>) =>
      t.role === 'textbox' &&
      !!(channel?.editor ?? /mind|happening|what.s up|new post|post text|分享|新帖|嘟文|想法/i).test(
        labelOf(t)
      )
    if (channel) {
      for (let i = 0; i < 2; i++) {
        const targets = v.targets?.added || []
        if (targets.some((t) => authoring(t) || (uploads && t.capabilities?.includes('upload-file'))))
          break
        emit('composer', 'Open composer editor', 'running')
        const opener = await controls(
          'start',
          'Open the composer for this approved draft without submitting',
          (t) =>
            ['button', 'tab', 'link'].includes(t.role || '') &&
            channel.start.test(labelOf(t)) &&
            !channel.submit.test(labelOf(t)) &&
            !t.state.includes('submits-form')
        )
        const opened = await run('page.action', { ...opener, action: 'click' })
        requireThat(z.object({ success: z.literal(true) }).safeParse(opened).success, 'denied')
        await run('page.wait', { pageContextId, until: 'settled', timeoutMs: 5000 })
        v = await read()
        emit('composer', 'Composer opened', 'done')
      }
    }
    let media = 0
    if (uploads) {
      emit('upload', 'Upload media attachments', 'running', `${mediaTypes.length} file(s)`)
      const slot = await controls(
        'attach',
        `Choose whether the verified upload control matches the user-approved attachments (${mediaTypes.join(', ')}). Stop if the control is unrelated.`,
        (t) =>
          !!t.capabilities?.includes('upload-file') &&
          /media|attach|upload|select video|photo|cover|图片|附件|上传|选择视频|添加照片|封面/i.test(
            labelOf(t)
          )
      )
      const ids = await uploads()
      media = ids.length
      const result = await run('page.action', {
        ...slot,
        action: 'upload-file',
        ...(ids.length === 1 ? { uploadId: ids[0] } : { uploadIds: ids })
      })
      requireThat(z.object({ success: z.literal(true) }).safeParse(result).success, 'denied')
      await run('page.wait', { pageContextId, until: 'settled', timeoutMs: 12000 })
      v = await read()
      emit('upload', 'Media uploaded', 'done', `${media} file(s)`)
    }
    if (title) {
      emit('title', 'Fill post title', 'running')
      const field = await controls(
        'title',
        'Choose the empty title field for the approved article or note',
        (t) => t.role === 'textbox' && t.state.includes('empty') && /title|标题/i.test(labelOf(t))
      )
      const typed = z
        .object({ success: z.literal(true), contentVerified: z.literal(true), revision: z.string() })
        .parse(await run('page.action', { ...field, action: 'input', text: title }))
      v = await read()
      requireThat(typed.revision === v.revision, 'stale')
      emit('title', 'Title verified', 'done')
    }
    emit('compose', 'Fill post content', 'running')
    const editor = await controls(
      'compose',
      'Choose whether the empty composer matches the approved post. Stop if it does not.',
      (t) => authoring(t) && t.state.includes('empty') && !/标题|^title$/i.test(labelOf(t))
    )
    const input = z
      .object({ success: z.literal(true), contentVerified: z.literal(true), revision: z.string() })
      .safeParse(await run('page.action', { ...editor, action: 'input', text: body }))
    requireThat(input.success, 'denied')
    v = await read()
    requireThat(v.revision === input.data.revision, 'stale')
    emit('compose', 'Post content verified', 'done')
    if (mode === 'draft') {
      emit('submit', 'Save platform draft', 'running')
      const draftButton = await controls(
        'draft',
        'Choose the save-draft control without publishing publicly. Stop if the control would publish.',
        (t) =>
          t.role === 'button' && !!channel?.draft?.test(labelOf(t)) && !channel.submit.test(labelOf(t))
      )
      const key = await commit()
      const saved = await run('page.action', { ...draftButton, action: 'click' }, key)
      requireThat(z.object({ success: z.literal(true) }).safeParse(saved).success, 'unexpected')
      await run('page.wait', { pageContextId, until: 'settled', timeoutMs: 5000 })
      const after = await read()
      emit('submit', 'Saved as platform draft', 'done', after.url)
      return { url: after.url, revision: after.revision, media, drafted: true as const }
    }
    emit('submit', 'Submit public post', 'running')
    const button = await controls(
      'submit',
      'Check if this is the submit control for the approved public post. The editor verified the exact draft. Stop if the control is unrelated.',
      (t) =>
        t.role === 'button' &&
        (channel?.submit ?? /^(post|publish|嘟嘟|发布|发帖|发送)[!！]?$/i).test(labelOf(t))
    )
    const key = await commit()
    const result = await run('page.action', { ...button, action: 'click' }, key)
    requireThat(z.object({ success: z.literal(true) }).safeParse(result).success, 'unexpected')
    await run('page.wait', { pageContextId, until: 'settled', timeoutMs: 5000 })
    const receipt = await read()
    emit('submit', 'Submission sent', 'done')
    if (channel && !postPath(site, receipt.url)) {
      emit('verify', 'Verify published post URL', 'running')
      const address = receiptLink(receipt, site)
      return { url: address, revision: null, media, drafted: false as const }
    }
    emit('verify', 'Verify published post', 'running', receipt.url)
    article(receipt, site, body, media, title)
    emit('verify', 'Published post verified', 'done', receipt.url)
    return { url: receipt.url, revision: receipt.revision, media, drafted: false as const }
  })
  if (outcome.drafted) return { url: outcome.url, revision: outcome.revision ?? '', drafted: true }
  if (outcome.revision === null) {
    const verified = await verify(
      { ...p, site: { ...site, url: outcome.url } },
      body,
      outcome.media,
      title
    )
    emit('verify', 'Published post verified', 'done', verified.url)
    return { ...verified, drafted: false }
  }
  return { url: outcome.url, revision: outcome.revision, drafted: false }
}
export async function replyToPost(p: PageTask, replyText: string, commit: () => Promise<string>) {
  const { site, decide, run } = p
  requireThat(!site.readOnly, 'unsupported')
  return task(p, 'reply', async (pageContextId, read) => {
    let v = await read()
    requireThat(v.url === site.url, 'denied')
    const targets = v.targets?.added || []
    const boxes = targets
      .filter(
        (t) =>
          t.role === 'textbox' &&
          !t.state.includes('disabled') &&
          /reply|comment|评论|回复|说点什么|写评论/i.test(labelOf(t))
      )
      .slice(0, 6)
    requireThat(boxes.length >= 1, 'unsupported')
    const boxChoices = boxes.length === 1 ? ['compose'] : boxes.map((x) => 'target:' + x.id)
    const pickedBox = await decide('Choose the comment/reply input for this verified post', boxChoices, {
      url: site.url,
      account: site.handle,
      controls: boxes.map((x) => ({ id: x.id, label: labelOf(x).slice(0, 100), role: x.role }))
    })
    const box = boxes.length === 1 ? boxes[0] : boxes.find((x) => 'target:' + x.id === pickedBox)
    requireThat(box, 'denied')
    const typed = z
      .object({ success: z.literal(true), contentVerified: z.literal(true), revision: z.string() })
      .safeParse(
        await run('page.action', {
          pageContextId,
          targetId: box.id,
          expectedRevision: v.revision,
          action: 'input',
          text: replyText
        })
      )
    requireThat(typed.success, 'denied')
    v = await read()
    const sendButtons = (v.targets?.added || [])
      .filter(
        (t) =>
          t.role === 'button' &&
          !t.state.includes('disabled') &&
          /^(reply|send|post|comment|发送|评论|回复|发布)$/i.test(labelOf(t))
      )
      .slice(0, 6)
    requireThat(sendButtons.length >= 1, 'unsupported')
    const sendChoices = sendButtons.length === 1 ? ['submit'] : sendButtons.map((x) => 'target:' + x.id)
    const pickedSend = await decide(
      'Confirm the submit button for this single approved reply',
      sendChoices,
      {
        url: site.url,
        account: site.handle,
        controls: sendButtons.map((x) => ({
          id: x.id,
          label: labelOf(x).slice(0, 100),
          role: x.role
        }))
      }
    )
    const sendBtn =
      sendButtons.length === 1
        ? sendButtons[0]
        : sendButtons.find((x) => 'target:' + x.id === pickedSend)
    requireThat(sendBtn, 'denied')
    const key = await commit()
    const sent = await run(
      'page.action',
      {
        pageContextId,
        targetId: sendBtn.id,
        expectedRevision: v.revision,
        action: 'click'
      },
      key
    )
    requireThat(z.object({ success: z.literal(true) }).safeParse(sent).success, 'unexpected')
    await run('page.wait', { pageContextId, until: 'settled', timeoutMs: 5000 })
    const after = await read()
    return { url: after.url, revision: after.revision }
  })
}
// Some creator consoles return a toast with a public permalink instead of navigating.
function receiptLink(v: View, site: Site) {
  const links = new Set<string>()
  for (const e of tryDocument(v)) {
    if (
      e.tagName !== 'a' ||
      !attr(e, 'href') ||
      !/^(view (?:post|video|article)|see post|查看(?:作品|视频|笔记|文章|帖子|动态|原文))$/i.test(
        attr(e, 'aria-label') || text(e)
      )
    )
      continue
    try {
      const url = new URL(attr(e, 'href'), v.url).href
      if (postPath(site, url)) links.add(url)
    } catch {
      continue
    }
  }
  requireThat(links.size === 1, 'unexpected')
  return [...links][0]
}
