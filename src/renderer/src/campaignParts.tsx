import { useEffect, useState, type ReactNode } from 'react'
import { ArrowLeft, Film, Image as ImageIcon, Layers, Send, Upload, X } from 'lucide-react'
import type { Output } from '../../shared/api'
import { canUseAgent } from '../../shared/agents'
import { acceptsMedia, charCount, type MediaRule, type PublishRules } from '../../shared/publishing'
import type { Account, Asset } from '../../shared/types'
import { MediaMultiCombobox } from './Combobox'
import { AccountName } from './Identity'
import { brand, call, get, notify, refresh, run, state, t } from './state'
import './operations.css'

export type Campaign = Output<'campaign.list'>[number]
export type Variant = Campaign['variants'][number]
export type Issue = Variant['compliance']['issues'][number]
export type Mode = 'publish' | 'draft'

export function mediaRule(media: MediaRule, max = 4) {
  switch (media) {
    case 'video':
      return t('Requires 1 MP4 or MOV video', '需要 1 个 MP4 或 MOV 视频')
    case 'cover':
      return t('Requires 1 JPEG or PNG cover', '需要 1 张 JPEG 或 PNG 封面')
    case 'photos':
      return t('Requires 1–9 JPEG or PNG images', '需要 1–9 张 JPEG 或 PNG 图片')
    case 'optional':
      return t(
        'Optional: up to 4 JPEG/PNG images or 1 video',
        '可选：最多 4 张 JPEG/PNG 图片或 1 个视频'
      )
    default:
      return t(`Optional: up to ${max} files`, `可选：最多 ${max} 个文件`)
  }
}

export function issueText(i: Issue, rules?: PublishRules) {
  const count = `${i.length}/${i.limit}`
  switch (i.ruleId) {
    case 'channel-title-required':
      return t(`Add a title (up to ${i.limit} characters)`, `请填写标题（最多 ${i.limit} 字）`)
    case 'channel-title-limit':
      return t(`Title is too long (${count})`, `标题超出长度限制（${count}）`)
    case 'channel-body-required':
      return t('Add the post text', '请填写正文')
    case 'channel-body-limit':
      return t(`Text is too long (${count})`, `正文超出长度限制（${count}）`)
  }
  if (i.category === 'media') return mediaRule(i.ruleId.slice(6) as MediaRule, rules?.maxFiles)
  const kind = {
    'ad-law': t('Advertising claim', '广告法极限词'),
    diversion: t('Off-platform diversion', '站外导流'),
    disclosure: t('Disclosure rule', '披露规则'),
    custom: t('Brand rule', '品牌规则'),
    limit: ''
  }[i.category]
  return t(`${kind}: “${i.phrase}”`, `${kind}：「${i.phrase}」`)
}

export function replacePhrase(text: string, phrase: string, replacement: string) {
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return text.replace(new RegExp(escaped, 'gi'), () => replacement)
}

export function Issues({
  issues,
  rules,
  onReplace
}: {
  issues: Issue[]
  rules?: PublishRules
  onReplace?: (i: Issue) => void
}) {
  return (
    <>
      {issues.map((i) => (
        <div
          key={i.ruleId + i.phrase}
          className={'opsLintBar ' + (i.severity === 'block' ? 'danger' : 'warn')}
        >
          <span>{issueText(i, rules)}</span>
          {onReplace && i.phrase && i.replacement && (
            <button type="button" className="sm" onClick={() => onReplace(i)}>
              {t(`Replace with “${i.replacement}”`, `替换为「${i.replacement}」`)}
            </button>
          )}
        </div>
      ))}
    </>
  )
}

export function deliveryLabel(s: string) {
  const labels: Record<string, [string, string]> = {
    scheduled: [t('Scheduled', '已计划'), 'info'],
    preparing: [t('Running', '执行中'), 'info'],
    needs_user: [t('Sign-in required', '需要登录验证'), 'warn'],
    uncertain: [t('Unconfirmed · do not retry', '结果未知 · 请勿重试'), 'danger'],
    verified: [t('Published & verified', '已发布并核实'), 'ok'],
    drafted: [t('Saved as platform draft', '已存为平台草稿'), 'ok'],
    blocked: [t('Stopped before submission', '提交前已停止'), 'danger'],
    cancelled: [t('Canceled', '已取消'), '']
  }
  const [label, tone] = labels[s] ?? [s, '']
  return { label, tone }
}

export const when = (ms: number) =>
  new Date(ms).toLocaleString(get().data?.locale || 'en', { dateStyle: 'medium', timeStyle: 'short' })

export function toLocalInput(ms: number | null) {
  if (!ms) return ''
  const d = new Date(ms - new Date(ms).getTimezoneOffset() * 60_000)
  return d.toISOString().slice(0, 16)
}
export function fromLocalInput(value: string) {
  const ms = value ? new Date(value).getTime() : NaN
  return Number.isFinite(ms) ? ms : null
}

export function useEngineCheck() {
  const { data, agentResults, agentScan } = state()
  return (id: string) =>
    !!id &&
    (!!data?.profiles.some((p) => p.id === id) ||
      canUseAgent(id, agentResults, agentScan === 'ready', !!data?.agentServices[id]))
}

export function VariantAccount({ v }: { v: Variant }) {
  const account = state((s) => s.data?.accounts.find((a) => a.id === v.accountId))
  const fallback: Account = {
    id: v.accountId,
    platform: v.platform,
    label: v.accountLabel,
    handle: v.accountHandle
  }
  return <AccountName account={account ?? fallback} />
}

export function Field({
  label,
  hint,
  children
}: {
  label: string
  hint?: ReactNode
  children: ReactNode
}) {
  return (
    <div className="campField">
      <div className="row">
        <span>{label}</span>
        <span className="push" />
        {hint}
      </div>
      {children}
    </div>
  )
}

export function Counter({ text, limit }: { text: string; limit: number }) {
  const n = charCount(text)
  return (
    <small className={n > limit ? 'campOver' : ''}>
      {n}/{limit}
    </small>
  )
}

export function ModePicker({
  value,
  onChange,
  draft = true
}: {
  value: Mode
  onChange: (m: Mode) => void
  draft?: boolean
}) {
  return (
    <div className="segmented" role="group" aria-label={t('Delivery mode', '发布方式')}>
      <button type="button" aria-pressed={value === 'publish'} onClick={() => onChange('publish')}>
        <Send />
        {t('Publish publicly', '公开发布')}
      </button>
      {draft && (
        <button type="button" aria-pressed={value === 'draft'} onClick={() => onChange('draft')}>
          <Layers />
          {t('Save as platform draft', '保存为平台草稿')}
        </button>
      )}
    </div>
  )
}

export function TimeInput({
  value,
  onChange,
  label,
  name
}: {
  value: string
  onChange: (v: string) => void
  label: string
  name?: string
}) {
  return (
    <div className="row campTime">
      <input
        type="datetime-local"
        name={name}
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onClick={(e) => {
          const input = e.currentTarget
          if (!input.showPicker || navigator.userActivation?.isActive === false) return
          e.preventDefault()
          input.showPicker()
        }}
      />
      {value && (
        <button type="button" className="sm ghost" onClick={() => onChange('')}>
          {t('Clear', '清除')}
        </button>
      )}
    </div>
  )
}

const previews = new Map<string, Promise<string>>()
function preview(asset: Asset) {
  let hit = previews.get(asset.id)
  if (!hit) {
    hit = call('media.read', { brand: brand(), id: asset.id })
      .then(
        (bytes) =>
          new Promise<string>((resolve) => {
            const reader = new FileReader()
            reader.onload = () => resolve(String(reader.result))
            reader.onerror = () => resolve('')
            reader.readAsDataURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: asset.mime }))
          })
      )
      .catch(() => '')
    if (previews.size > 60) previews.delete(previews.keys().next().value!)
    previews.set(asset.id, hit)
  }
  return hit
}

function Thumb({ asset }: { asset: Asset }) {
  const [src, setSrc] = useState('')
  const video = asset.mime.startsWith('video/')
  useEffect(() => {
    let live = true
    if (!video && asset.size <= 12 * 1024 * 1024) void preview(asset).then((url) => live && setSrc(url))
    return () => {
      live = false
    }
  }, [asset.id])
  return (
    <span className="campThumb">
      {src ? <img src={src} alt="" /> : video ? <Film aria-hidden /> : <ImageIcon aria-hidden />}
    </span>
  )
}

export function MediaList({ ids, onChange }: { ids: string[]; onChange?: (ids: string[]) => void }) {
  const media = state((s) => s.data?.media) ?? []
  if (!ids.length) return null
  return (
    <ul className="campMedia" aria-label={t('Media for this post', '本条内容的素材')}>
      {ids.map((id, i) => {
        const asset = media.find((m) => m.id === id)
        if (!asset) return null
        return (
          <li key={id} title={asset.name}>
            <Thumb asset={asset} />
            <small>{asset.name}</small>
            {onChange && (
              <span className="campMediaActions">
                {i > 0 && (
                  <button
                    type="button"
                    className="sm ghost"
                    aria-label={t(`Move ${asset.name} earlier`, `前移 ${asset.name}`)}
                    onClick={() => {
                      const next = [...ids]
                      ;[next[i - 1], next[i]] = [next[i], next[i - 1]]
                      onChange(next)
                    }}
                  >
                    <ArrowLeft />
                  </button>
                )}
                <button
                  type="button"
                  className="sm ghost"
                  aria-label={t(`Remove ${asset.name}`, `移除 ${asset.name}`)}
                  onClick={() => onChange(ids.filter((x) => x !== id))}
                >
                  <X />
                </button>
              </span>
            )}
          </li>
        )
      })}
    </ul>
  )
}

export function MediaPicker({
  ids,
  onChange,
  rules
}: {
  ids: string[]
  onChange: (ids: string[]) => void
  rules?: PublishRules
}) {
  const media = state((s) => s.data?.media) ?? []
  const max = rules?.maxFiles ?? 12
  const usable = (m: Asset) => !rules || acceptsMedia(rules, m.mime)
  return (
    <Field
      label={t('Media', '素材')}
      hint={
        <small>
          {rules
            ? mediaRule(rules.media, rules.maxFiles)
            : t('Each account gets the files its platform accepts', '各账号将自动选用其平台支持的文件')}
        </small>
      }
    >
      <div className="row">
        <div style={{ flex: 1, minWidth: 0 }}>
          <MediaMultiCombobox
            assets={media.filter((m) => usable(m) || ids.includes(m.id))}
            values={ids}
            onChange={onChange}
            max={max}
          />
        </div>
        <button
          type="button"
          onClick={() =>
            run(async () => {
              const asset = await call('media.import', { brand: brand() })
              if (!asset) return
              await refresh()
              if (!usable(asset)) {
                notify(
                  t(
                    'The file is in your library, but this platform does not accept its format.',
                    '文件已存入素材库，但该平台不支持此格式。'
                  ),
                  true
                )
                return
              }
              if (max > 1 && ids.length >= max) {
                notify(
                  t(
                    'The file is in your library. Remove a file to attach it.',
                    '文件已存入素材库。请先移除一个文件再添加。'
                  ),
                  true
                )
                return
              }
              onChange(max === 1 ? [asset.id] : [...ids, asset.id].slice(0, max))
            })
          }
        >
          <Upload />
          {t('Import media', '导入素材')}
        </button>
      </div>
      <MediaList ids={ids} onChange={onChange} />
    </Field>
  )
}
