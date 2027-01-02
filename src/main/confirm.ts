import { referenceLabel } from '../shared/video'
import { basename } from 'node:path'
import { platforms, providers, tools } from '../shared/catalog'
import { agentFor } from '../shared/agents'
import type { Approval } from '../features/social/ports'
import type { ConfirmDetail, ConfirmPrompt, ConfirmTarget, Locale } from '../shared/types'

const binaryToTool: Record<string, string> = {
  codex: 'codex',
  claude: 'claude',
  gemini: 'gemini',
  agy: 'antigravity',
  antigravity: 'antigravity',
  'cursor-agent': 'cursor',
  cursor: 'cursor',
  codebuddy: 'codebuddy',
  qwen: 'qwen-code',
  'qwen-code': 'qwen-code',
  pi: 'pi',
  dsh: 'dsh',
  opencode: 'opencode',
  openclaw: 'openclaw'
}

export function stripMarkdown(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/```[\s\S]*?```/g, (block) => block.replace(/^```[^\n]*\n?|\n?```$/g, ''))
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/(^|[\s(])(\*|_)(?=\S)(.+?)(?<=\S)\2(?=[\s).,!?:;]|$)/g, '$1$3')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^\s*>\s?/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function toolFromRaw(raw: string) {
  const trimmed = raw.trim()
  if (!trimmed) return undefined
  const direct = agentFor(trimmed)
  if (direct) return direct
  const base = basename(trimmed)
    .replace(/\.(exe|cmd|bat|mjs|cjs|js)$/i, '')
    .toLowerCase()
  const mappedId = binaryToTool[base]
  if (mappedId) return tools.find((item) => item.id === mappedId)
  return tools.find(
    (item) => item.id.toLowerCase() === base || item.name.toLowerCase() === trimmed.toLowerCase()
  )
}

function resolveEngineDetail(
  rawEngine: string,
  engineKey: string | undefined,
  zh: boolean
): ConfirmDetail | null {
  const parts = Array.from(
    new Set(
      rawEngine
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    )
  )
  const keyParts = engineKey
    ? Array.from(
        new Set(
          engineKey
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        )
      )
    : []

  if (keyParts.length === 1) {
    const tool = agentFor(keyParts[0])
    if (tool) {
      return {
        label: zh ? '执行引擎' : 'Engine',
        value: tool.name,
        tool: tool.id
      }
    }
  }

  const resolvedTools = parts
    .map((part) => toolFromRaw(part))
    .filter((x): x is NonNullable<typeof x> => !!x)
  const uniqueTools = Array.from(new Map(resolvedTools.map((t) => [t.id, t])).values())
  if (uniqueTools.length === 1 && resolvedTools.length === parts.length) {
    return {
      label: zh ? '执行引擎' : 'Engine',
      value: uniqueTools[0].name,
      tool: uniqueTools[0].id
    }
  }
  if (uniqueTools.length > 1 && resolvedTools.length === parts.length) {
    return {
      label: zh ? '执行引擎' : 'Engine',
      value: uniqueTools.map((t) => t.name).join(' · ')
    }
  }

  if (!parts.length) return null
  const label = parts.join(' · ')
  return {
    label: zh ? '执行引擎' : 'Engine',
    value: label,
    mono: label.includes('/') || label.includes('\\') || label.includes('.')
  }
}

function draftSource(source: Approval['postSource'], zh: boolean) {
  if (source === 'listing')
    return zh
      ? '使用已同步的作品标题或文案和原评论。'
      : 'Uses the synced title or caption and the original comment.'
  if (source === 'excerpt')
    return zh
      ? '使用已发布作品的节选和原评论。'
      : 'Uses an excerpt from the published post and the original comment.'
  return zh ? '使用已发布的作品正文和原评论。' : 'Uses the published post text and the original comment.'
}

export function formatApprovalPrompt(a: Approval, locale: Locale): ConfirmPrompt {
  const zh = locale === 'zh-CN'
  const titles: Record<Approval['purpose'], string> = zh
    ? {
        publish: '批准公开发布？',
        draft: '批准在平台保存草稿？',
        sync: '允许同步已发布内容？',
        watch: '批准只读监测？',
        start: '确认提交这条公开内容？',
        agent: '发送文稿给本地智能体？',
        'reply-draft': '生成回复草稿？',
        'video-batch': '批准批量生成？',
        'video-image': '生成一张付费参考图？',
        'video-take': '生成一个付费视频片段？',
        storyboard: '生成视频分镜？',
        adapt: '用 AI 改写这条内容？',
        reply: '批准通过 DSphere 发送评论回复？'
      }
    : {
        publish: 'Approve public delivery?',
        draft: 'Approve saving a platform draft?',
        sync: 'Sync published posts?',
        watch: 'Approve read-only monitoring?',
        start: 'Submit this public post now?',
        agent: 'Send text to the local agent?',
        'reply-draft': 'Generate a reply draft?',
        'video-batch': 'Approve batch generation?',
        'video-image': 'Generate one paid reference image?',
        'video-take': 'Generate one paid video take?',
        storyboard: 'Plan a video storyboard?',
        adapt: 'Adapt this content with AI?',
        reply: 'Approve sending this reply via DSphere?'
      }

  const details: ConfirmDetail[] = []
  let targets: ConfirmTarget[] | undefined

  if (a.summary?.targets?.length) {
    targets = a.summary.targets.map((item) => ({
      label: item.label,
      platform: item.platform,
      badge:
        item.mode === 'draft'
          ? zh
            ? '草稿'
            : 'Draft'
          : item.mode === 'publish'
            ? zh
              ? '公开'
              : 'Public'
            : undefined,
      meta: item.schedule,
      ...(item.review
        ? {
            content: item.review.content,
            details: [
              ...[
                item.review.model
                  ? {
                      label: zh ? '模型' : 'Model',
                      value: item.review.model.model,
                      ...item.review.model
                    }
                  : resolveEngineDetail(item.review.engine, item.review.engineKey, zh)
              ].filter((d): d is ConfirmDetail => !!d),
              {
                label: zh ? 'DSphere 浏览器' : 'DSphere Browser',
                value: item.review.instance,
                browser: true
              },
              {
                label: zh ? '素材' : 'Media',
                value: item.review.media.length ? item.review.media.join('\n') : zh ? '无' : 'None'
              }
            ]
          }
        : {})
    }))
  } else if (a.target) {
    details.push({
      label: zh ? '目标账号' : 'Target',
      value: a.target,
      ...(a.platform ? { platform: a.platform } : {})
    })
  }

  if (a.purpose === 'reply' && a.commentAuthor && a.platform) {
    details.push({ label: zh ? '回复对象' : 'Reply to', value: a.commentAuthor, platform: a.platform })
    if (a.summary?.source) details.push({ label: zh ? '原评论' : 'Comment', value: a.summary.source })
  }
  const drafting = a.purpose === 'reply-draft'
  const generating =
    a.purpose === 'video-take' || a.purpose === 'video-image' || a.purpose === 'video-batch'
  const planning = a.purpose === 'storyboard'
  const adapting = a.purpose === 'adapt' || planning || generating
  const reviewed = !!a.summary?.targets?.some((item) => item.review)
  if (drafting && a.summary?.source)
    details.push({ label: zh ? '原评论' : 'Comment', value: a.summary.source })
  const engineDetail = a.model
    ? { label: zh ? '模型' : 'Model', value: a.model.model, ...a.model }
    : resolveEngineDetail(a.engine, a.engineKey, zh)
  if (engineDetail && !reviewed) details.push(engineDetail)

  const destinations = Array.from(
    new Set(
      a.destination
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean)
    )
  )
  if (destinations.length) {
    details.push({
      label:
        drafting || adapting ? (zh ? '服务地址' : 'Provider host') : zh ? '目标页面' : 'Destination',
      value: destinations.join('\n'),
      mono: true
    })
  }

  const characterUpload = a.characters?.length
    ? zh
      ? '每次生成图片都会上传下列角色原图（含文件元数据）、提示词及参数。请确认你有权分享这些图片。'
      : 'Each image request uploads the character originals below, including file metadata, with the prompt and settings. Confirm you can share them.'
    : undefined
  a.characters?.forEach((image, index) =>
    details.push({
      label: (zh ? '角色参考图 ' : 'Character ref ') + (index + 1),
      imageId: image.id,
      value:
        image.name +
        ' · ' +
        image.width +
        ' × ' +
        image.height +
        ' · ' +
        (image.size / 1e6).toFixed(2) +
        ' MB'
    })
  )
  if (a.purpose === 'video-batch' && a.batch?.length) {
    const clips = !!a.batch[0].image
    const count = a.batch.length
    for (const { shot, image, description } of a.batch) {
      details.push({
        label: (zh ? '镜头 ' : 'Shot ') + (shot + 1),
        imageId: image?.id,
        value:
          (image ? image.name + ' · ' + image.width + ' × ' + image.height + '\n' : '') + description
      })
    }
    return {
      title: clips
        ? zh
          ? `生成 ${count} 个付费片段？`
          : `Generate ${count} paid ${count === 1 ? 'clip' : 'clips'}?`
        : zh
          ? `生成 ${count} 张付费参考图？`
          : `Generate ${count} paid ${count === 1 ? 'image' : 'images'}?`,
      message:
        a.description +
        ' · ' +
        (clips
          ? zh
            ? '每个镜头只上传下方对应的原图（含元数据）及镜头描述和参数。'
            : 'Each clip uses only its listed original image, including metadata, with the direction and settings shown.'
          : (characterUpload ??
              (zh
                ? '仅发送以下图片提示词和参数。'
                : 'Only these image prompts and settings will be sent.')) +
            (zh ? '生成视频需要另行批准。' : ' Clips require separate approval.')),
      details,
      note: zh
        ? '按次计费。停止后，已提交的请求仍可能产生费用。'
        : 'Provider rates apply per request. Stopping does not cancel work already submitted.',
      tone: 'primary',
      confirmLabel: zh ? '同意计费并生成' : 'Accept charges and generate',
      cancelLabel: zh ? '取消' : 'Cancel'
    }
  }
  if (a.purpose === 'video-image')
    return {
      title: titles[a.purpose],
      details,
      message:
        characterUpload ??
        (zh
          ? '仅发送下方提示词和生成参数。不会上传已有素材。'
          : 'Only this prompt and the image settings will be sent. No assets will be uploaded.'),
      preview: a.description,
      note: zh
        ? '按服务商价格计费。停止等待后仍可能产生费用。生成的图片将保存到素材库。'
        : 'Provider rates apply even if you stop waiting. The image will be saved to Assets.',
      tone: 'primary',
      confirmLabel: zh ? '同意计费并生成' : 'Accept charges and generate',
      cancelLabel: zh ? '取消' : 'Cancel'
    }
  if (generating)
    a.images?.forEach((image, index) =>
      details.push({
        label: referenceLabel(image.role, index, zh),
        imageId: image.id,
        value:
          image.name +
          ' · ' +
          image.width +
          ' × ' +
          image.height +
          ' · ' +
          (image.size / 1e6).toFixed(2) +
          ' MB'
      })
    )
  const rawPreview = a.summary?.preview ?? a.description
  const preview = reviewed
    ? undefined
    : drafting || adapting || a.purpose === 'reply'
      ? rawPreview
      : rawPreview
        ? stripMarkdown(rawPreview).slice(0, 600)
        : undefined
  const uniquePlatforms = targets
    ? Array.from(new Set(targets.map((item) => item.platform)))
    : a.platform
      ? [a.platform]
      : []

  return {
    title: titles[a.purpose],
    message: generating
      ? a.images?.length
        ? zh
          ? '将上传下列原始图片（包含文件元数据）、镜头描述和生成参数。请确认你有权分享这些图片。'
          : 'The listed original images, including embedded metadata, will be uploaded with this direction and settings. Confirm you can share them.'
        : zh
          ? '仅发送以下镜头描述和参数。'
          : 'Only this direction and these settings will be sent.'
      : planning
        ? zh
          ? '所选引擎将收到以下画幅和脚本。'
          : 'The selected engine will receive this frame shape and script.'
        : drafting
          ? draftSource(a.postSource, zh)
          : adapting
            ? zh
              ? '以下内容将发送给所选引擎，用于生成各账号的文案。'
              : 'The content below is sent to the selected engine to write copy for each account.'
            : a.commentAuthor
              ? undefined
              : a.summary?.source || undefined,
    ...(targets?.length ? { targets } : {}),
    ...(details.length ? { details } : {}),
    ...(preview ? { preview } : {}),
    note: generating
      ? zh
        ? '费用未知，按服务商价格计费。关闭窗口或停止查询不会取消远程任务。'
        : 'The price is unknown. Provider rates apply. Closing this window or stopping checks will not cancel the remote job.'
      : planning
        ? zh
          ? '可能产生费用。仅生成供审核的文字分镜，不会上传素材或发布。'
          : 'Charges may apply. Only a text storyboard is proposed. No media is sent or published.'
        : adapting
          ? zh
            ? '可能产生费用。生成的文案仅保存在本地供你审核，不会发布。'
            : 'Charges may apply. Generated copy stays local for your review and is not published.'
          : drafting
            ? zh
              ? '所选引擎将收到上面的内容，可能产生费用。草稿仅供编辑，发送前仍需你确认。'
              : 'The selected engine will receive this content. Charges may apply. You can edit the draft before approving a reply.'
            : zh
              ? '所选引擎将接收操作所需的网页控件和目标信息，可能产生费用。'
              : 'The selected engine receives necessary page controls and target details. Charges may apply.',
    ...(uniquePlatforms.length === 1 ? { platform: uniquePlatforms[0] } : {}),
    ...(uniquePlatforms.length === 0 && engineDetail?.tool ? { tool: engineDetail.tool } : {}),
    tone: 'primary',
    confirmLabel: generating
      ? zh
        ? '同意计费并生成'
        : 'Accept charges and generate'
      : planning
        ? zh
          ? '生成分镜'
          : 'Plan storyboard'
        : adapting
          ? zh
            ? '生成文案'
            : 'Generate copy'
          : drafting
            ? zh
              ? '生成草稿'
              : 'Generate draft'
            : zh
              ? '批准'
              : 'Approve',
    cancelLabel: zh ? '取消' : 'Cancel'
  }
}

export function formatWorkConfirmPrompt(value: string, platform: string, locale: Locale): ConfirmPrompt {
  const zh = locale === 'zh-CN'
  const lines = value
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
  const plat = platforms.find((p) => p.id === platform)
  const details: ConfirmDetail[] = []
  if (lines[0]) {
    details.push({
      label: zh ? '账号' : 'Account',
      value: lines[0],
      platform: plat ? platform : undefined
    })
  }
  if (lines.length > 1) {
    details.push({
      label: zh ? '变更内容' : 'Changes',
      value: lines.slice(1).join('\n')
    })
  }
  return {
    title: zh ? '将已审核的账号更改提交到工作门户？' : 'Apply reviewed changes to DSphere Work Portal?',
    message: zh
      ? '确认后将通过 DSphere 工作门户同步更新该账号记录，不包含登录凭据。'
      : 'This updates the linked account record in DSphere Work Portal. Credentials are never synced.',
    ...(details.length ? { details } : {}),
    ...(plat ? { platform } : {}),
    tone: 'primary',
    confirmLabel: zh ? '继续' : 'Continue',
    cancelLabel: zh ? '取消' : 'Cancel'
  }
}

function providerForHostOrModel(host: string, model: string) {
  const cleanHost = host.trim().toLowerCase()
  const byHost = providers.find((p) =>
    p.profiles.some((r) => {
      try {
        return new URL(r.baseUrl).host.toLowerCase() === cleanHost
      } catch {
        return false
      }
    })
  )
  if (byHost) return byHost.id
  const byModel = providers.find((p) => p.profiles.some((r) => r.models.some((m) => m.id === model)))
  return byModel?.id || ''
}

export function formatProviderConfirmPrompt(
  action: 'generate' | 'test',
  host: string,
  model: string,
  locale: Locale
): ConfirmPrompt {
  const zh = locale === 'zh-CN'
  const provider = providerForHostOrModel(host, model)
  const details: ConfirmDetail[] = [
    ...(model
      ? [
          {
            label: zh ? '模型' : 'Model',
            value: model,
            model,
            provider
          }
        ]
      : []),
    {
      label: zh ? '服务地址' : 'Endpoint',
      value: host,
      mono: true
    }
  ]
  return {
    title:
      action === 'test'
        ? zh
          ? '发送测试请求？'
          : 'Send a test request?'
        : zh
          ? '发送提示词和当前文稿？'
          : 'Send prompt and current draft?',
    message:
      action === 'test'
        ? zh
          ? '将向该模型服务发送一条简短的连通性校验请求。'
          : 'Sends a short connectivity check request to verify credentials and model access.'
        : zh
          ? '将使用当前所选模型服务生成内容。'
          : 'Sends your prompt and current draft to the selected model provider.',
    details,
    note: zh ? '提供商可能按量计费。' : 'Provider charges may apply.',
    tone: 'primary',
    confirmLabel: zh ? '发送' : 'Send',
    cancelLabel: zh ? '取消' : 'Cancel'
  }
}
