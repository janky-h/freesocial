import { useEffect, useId, useMemo, useRef, useState } from 'react'
import {
  Check,
  ChevronDown,
  Code2,
  File,
  FileText,
  Globe,
  Image as ImageIcon,
  MessageSquare,
  Paperclip,
  Plus,
  Search,
  X
} from 'lucide-react'
import { AssetThumbnail } from './AssetThumbnail'
import { maxImageBytes } from '../../shared/video'
import { platforms, providers, tools } from '../../shared/catalog'
import { agentFor } from '../../shared/agents'
import { channelFor } from '../../shared/channels'
import { go, state, t } from './state'
import { AccountName, DS, Model, ProfileName, Tool } from './Identity'
import type { Account, Asset, BrowserStatus } from '../../shared/types'
import type { ContentSessionSummary, SessionCover } from '../../features/content'
import { COVER_PRESETS, coverPresetFor, platformCoverPresets } from '../../shared/covers'
import type { SessionArtifact } from './artifacts'

type EngineOption =
  | {
      kind: 'agent'
      id: string
      label: string
      disabled: boolean
      ready: boolean
      tool: (typeof tools)[number]
    }
  | {
      kind: 'profile'
      id: string
      label: string
      disabled: boolean
      ready: boolean
      profile: NonNullable<ReturnType<typeof state.getState>['data']>['profiles'][number]
    }

function useComboboxDismiss(open: boolean, close: () => void) {
  const rootRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: Event) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) close()
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open, close])
  return rootRef
}

export function useEngineOptions() {
  const { data, agentResults, agentScan } = state()
  return useMemo<EngineOption[]>(() => {
    if (!data) return []
    const local: EngineOption[] = tools.flatMap((tool) => {
      const record = agentResults?.find((r) => r.id === tool.id && r.detected)
      if (!record) return []
      const ready = record.direct || !!data.agentServices[tool.id]
      return [
        {
          kind: 'agent' as const,
          id: tool.id,
          label: tool.name,
          disabled: agentScan !== 'ready' || !ready,
          ready,
          tool
        }
      ]
    })
    const models: EngineOption[] = data.profiles.map((profile) => {
      const prov = providers.find((p) => p.id === profile.provider)
      const provNames = prov ? `${prov.name.en} ${prov.name['zh-CN']}` : profile.provider
      return {
        kind: 'profile' as const,
        id: profile.id,
        label: `${provNames} ${profile.model}`,
        disabled: false,
        ready: true,
        profile
      }
    })
    return [...local, ...models]
  }, [data, agentResults, agentScan])
}

export function EngineCombobox({
  value,
  onChange,
  ariaLabel,
  compact = false,
  placement = 'down'
}: {
  value: string
  onChange: (id: string) => void
  ariaLabel?: string
  compact?: boolean
  placement?: 'down' | 'up'
}) {
  const { data } = state()
  const options = useEngineOptions()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const rootRef = useComboboxDismiss(open, () => setOpen(false))
  const searchRef = useRef<HTMLInputElement>(null)
  const listboxId = useId()

  useEffect(() => {
    if (open) searchRef.current?.focus({ preventScroll: true })
    else setQuery('')
  }, [open])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return options
    return options.filter(
      (opt) => opt.label.toLowerCase().includes(q) || opt.id.toLowerCase().includes(q)
    )
  }, [options, query])

  const agentOptions = filtered.filter((o) => o.kind === 'agent')
  const modelOptions = filtered.filter((o) => o.kind === 'profile')

  const selectedProfile = data?.profiles.find((p) => p.id === value)
  const selectedTool = value ? agentFor(value.replace(/^guided:/, '')) : undefined

  return (
    <div className={'combobox' + (compact ? ' comboboxCompact' : '')} ref={rootRef}>
      <button
        type="button"
        className={'comboboxTrigger' + (compact ? ' compact' : '')}
        role="combobox"
        aria-label={ariaLabel || t('Local agent or model', '本地智能体或模型')}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={listboxId}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="comboboxValue">
          {selectedTool ? (
            <Tool item={selectedTool} />
          ) : selectedProfile ? (
            <ProfileName p={selectedProfile} />
          ) : (
            <span className="comboboxPlaceholder">
              {compact
                ? t('Agent / Model', '智能体 / 模型')
                : t('Select local agent or model…', '选择本地智能体或模型…')}
            </span>
          )}
        </span>
        <ChevronDown className={'comboboxChevron' + (open ? ' open' : '')} aria-hidden />
      </button>

      {open && (
        <div
          className={
            'comboboxMenu' + (placement === 'up' ? ' upward' : '') + (compact ? ' alignEnd' : '')
          }
          role="listbox"
          id={listboxId}
        >
          {options.length > 3 && (
            <label className="search comboboxSearch">
              <Search />
              <input
                ref={searchRef}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('Filter agents or models…', '搜索智能体或模型…')}
                aria-label={t('Filter agents or models', '搜索智能体或模型')}
              />
            </label>
          )}
          <div className="comboboxList">
            {agentOptions.length > 0 && (
              <div className="comboboxGroupLabel">
                {t('Detected local agents', '已检测到的本地智能体')}
              </div>
            )}
            {agentOptions.map((opt) => (
              <button
                type="button"
                key={opt.id}
                role="option"
                className="comboboxOption"
                disabled={opt.disabled}
                aria-selected={value === opt.id}
                onClick={() => {
                  onChange(opt.id)
                  setOpen(false)
                }}
              >
                <Tool item={opt.tool} />
                <span className="comboboxMeta">
                  <small>{opt.ready ? t('Ready', '就绪') : t('Setup needed', '需配置')}</small>
                  {value === opt.id && <Check className="comboboxCheck" aria-hidden />}
                </span>
              </button>
            ))}

            {modelOptions.length > 0 && (
              <div className="comboboxGroupLabel">{t('Configured LLM models', '已配置的模型')}</div>
            )}
            {modelOptions.map((opt) => (
              <button
                type="button"
                key={opt.id}
                role="option"
                className="comboboxOption"
                aria-selected={value === opt.id}
                onClick={() => {
                  onChange(opt.id)
                  setOpen(false)
                }}
              >
                <ProfileName p={opt.profile} />
                <span className="comboboxMeta">
                  {value === opt.id && <Check className="comboboxCheck" aria-hidden />}
                </span>
              </button>
            ))}

            {!filtered.length && (
              <div className="comboboxEmpty">
                <small>
                  {options.length
                    ? t('No matching agent or model', '没有匹配的智能体或模型')
                    : t(
                        'No local agent or model ready yet. Scan local agents or add a model.',
                        '暂无可用智能体或模型，请先扫描本地智能体或添加模型配置。'
                      )}
                </small>
              </div>
            )}
          </div>
          <div className="comboboxFooter">
            <button
              type="button"
              className="sm ghost comboboxFooterBtn"
              onClick={() => {
                setOpen(false)
                go('engines', 'providers')
              }}
            >
              <Plus />
              {t('Add or manage LLM models…', '添加或管理 LLM 模型…')}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

export function InstanceCombobox({
  instances,
  value,
  onChange,
  ariaLabel
}: {
  instances: BrowserStatus['instances']
  value: string
  onChange: (id: string) => void
  ariaLabel?: string
}) {
  const [open, setOpen] = useState(false)
  const rootRef = useComboboxDismiss(open, () => setOpen(false))
  const listboxId = useId()

  const selected = instances.find((x) => x.id === value)

  return (
    <div className="combobox" ref={rootRef}>
      <button
        type="button"
        className="comboboxTrigger"
        role="combobox"
        aria-label={ariaLabel || t('DSphere Browser instance', 'DSphere 浏览器实例')}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={listboxId}
        disabled={!instances.length}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="comboboxValue">
          {selected ? (
            <span className="identity">
              <DS />
              <span>{selected.name}</span>
            </span>
          ) : (
            <span className="comboboxPlaceholder">
              {instances.length
                ? t('Select DSphere Browser instance…', '选择 DSphere 浏览器实例…')
                : t('No online instance', '无在线实例')}
            </span>
          )}
        </span>
        {selected && <span className="dot online" aria-hidden />}
        <ChevronDown className={'comboboxChevron' + (open ? ' open' : '')} aria-hidden />
      </button>

      {open && (
        <div className="comboboxMenu" role="listbox" id={listboxId}>
          <div className="comboboxList">
            {instances.map((inst) => (
              <button
                type="button"
                key={inst.id}
                role="option"
                className="comboboxOption"
                aria-selected={value === inst.id}
                onClick={() => {
                  onChange(inst.id)
                  setOpen(false)
                }}
              >
                <span className="identity">
                  <DS />
                  <span>{inst.name}</span>
                </span>
                <span className="comboboxMeta">
                  <span className="dot online" aria-hidden />
                  <small>{t('Online', '在线')}</small>
                  {value === inst.id && <Check className="comboboxCheck" aria-hidden />}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

export function AccountCombobox({
  accounts,
  value,
  onChange,
  disabled = false,
  includeAllLabel,
  placeholder,
  ariaLabel,
  isDisabledOption
}: {
  accounts: Account[]
  value: string
  onChange: (id: string) => void
  disabled?: boolean
  includeAllLabel?: string
  placeholder?: string
  ariaLabel?: string
  isDisabledOption?: (a: Account) => boolean
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const rootRef = useComboboxDismiss(open, () => setOpen(false))
  const searchRef = useRef<HTMLInputElement>(null)
  const listboxId = useId()

  useEffect(() => {
    if (open) searchRef.current?.focus({ preventScroll: true })
    else setQuery('')
  }, [open])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return accounts
    return accounts.filter((a) => [a.label, a.handle, a.platform].join(' ').toLowerCase().includes(q))
  }, [accounts, query])

  const selected = accounts.find((a) => a.id === value)

  return (
    <div className="combobox" ref={rootRef}>
      <button
        type="button"
        className="comboboxTrigger"
        role="combobox"
        aria-label={ariaLabel || t('Social account', '社交账号')}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={listboxId}
        disabled={disabled || (!accounts.length && !includeAllLabel)}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="comboboxValue">
          {selected ? (
            <AccountName account={selected} />
          ) : includeAllLabel && !value ? (
            <span>{includeAllLabel}</span>
          ) : (
            <span className="comboboxPlaceholder">
              {placeholder || t('Select account…', '选择账号…')}
            </span>
          )}
        </span>
        <ChevronDown className={'comboboxChevron' + (open ? ' open' : '')} aria-hidden />
      </button>

      {open && (
        <div className="comboboxMenu" role="listbox" id={listboxId}>
          {accounts.length > 3 && (
            <label className="search comboboxSearch">
              <Search />
              <input
                ref={searchRef}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('Filter accounts…', '搜索账号…')}
                aria-label={t('Filter accounts', '搜索账号')}
              />
            </label>
          )}
          <div className="comboboxList">
            {includeAllLabel && (
              <button
                type="button"
                role="option"
                className="comboboxOption"
                aria-selected={!value}
                onClick={() => {
                  onChange('')
                  setOpen(false)
                }}
              >
                <span>{includeAllLabel}</span>
                <span className="comboboxMeta">
                  {!value && <Check className="comboboxCheck" aria-hidden />}
                </span>
              </button>
            )}
            {filtered.map((a) => {
              const optDisabled = isDisabledOption?.(a) ?? false
              return (
                <button
                  type="button"
                  key={a.id}
                  role="option"
                  className="comboboxOption"
                  disabled={optDisabled}
                  aria-selected={value === a.id}
                  onClick={() => {
                    onChange(a.id)
                    setOpen(false)
                  }}
                >
                  <AccountName account={a} />
                  <span className="comboboxMeta">
                    <small>{a.handle}</small>
                    {value === a.id && <Check className="comboboxCheck" aria-hidden />}
                  </span>
                </button>
              )
            })}
            {!filtered.length && (
              <div className="comboboxEmpty">
                <small>{t('No matching accounts', '没有匹配的账号')}</small>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

export function AccountMultiCombobox({
  accounts,
  values,
  onChange,
  onlineInstances,
  isAutomated,
  ariaLabel
}: {
  accounts: Account[]
  values: string[]
  onChange: (ids: string[]) => void
  onlineInstances: string[]
  isAutomated: (a: Account) => boolean
  ariaLabel?: string
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const rootRef = useComboboxDismiss(open, () => setOpen(false))
  const searchRef = useRef<HTMLInputElement>(null)
  const listboxId = useId()

  useEffect(() => {
    if (open) searchRef.current?.focus({ preventScroll: true })
    else setQuery('')
  }, [open])

  const selectedSet = useMemo(() => new Set(values), [values])
  const selectedAccounts = useMemo(
    () => accounts.filter((a) => selectedSet.has(a.id)),
    [accounts, selectedSet]
  )
  const readyIds = useMemo(
    () =>
      accounts
        .filter((a) => isAutomated(a) && !!a.instance && onlineInstances.includes(a.instance))
        .map((a) => a.id),
    [accounts, isAutomated, onlineInstances]
  )

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return accounts
    return accounts.filter((a) => [a.label, a.handle, a.platform].join(' ').toLowerCase().includes(q))
  }, [accounts, query])

  function toggle(id: string) {
    onChange(selectedSet.has(id) ? values.filter((x) => x !== id) : [...values, id])
  }

  return (
    <div className="combobox" ref={rootRef}>
      <button
        type="button"
        className="comboboxTrigger comboboxMultiTrigger"
        role="combobox"
        aria-label={ariaLabel || t('Target accounts', '目标账号')}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={listboxId}
        disabled={!accounts.length}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="comboboxValue">
          {selectedAccounts.length > 0 ? (
            <span className="comboboxTags">
              {selectedAccounts.slice(0, 6).map((a) => (
                <span key={a.id} className="comboboxTag">
                  <AccountName account={a} />
                  <span
                    role="button"
                    tabIndex={-1}
                    className="comboboxTagRemove"
                    aria-label={t('Remove ', '移除 ') + a.label}
                    onClick={(e) => {
                      e.stopPropagation()
                      toggle(a.id)
                    }}
                  >
                    <X />
                  </span>
                </span>
              ))}
              {selectedAccounts.length > 6 && (
                <span className="pill muted">+{selectedAccounts.length - 6}</span>
              )}
            </span>
          ) : (
            <span className="comboboxPlaceholder">
              {accounts.length
                ? t('Select one or more target accounts…', '选择一个或多个目标账号…')
                : t('No accounts available', '暂无可用账号')}
            </span>
          )}
        </span>
        {selectedAccounts.length > 0 && <span className="pill muted">{selectedAccounts.length}</span>}
        <ChevronDown className={'comboboxChevron' + (open ? ' open' : '')} aria-hidden />
      </button>

      {open && (
        <div className="comboboxMenu" role="listbox" aria-multiselectable="true" id={listboxId}>
          <label className="search comboboxSearch">
            <Search />
            <input
              ref={searchRef}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('Filter accounts by name or platform…', '按账号名称或平台筛选…')}
              aria-label={t('Filter target accounts', '筛选目标账号')}
            />
          </label>
          <div className="comboboxMenuBar">
            {readyIds.length > 0 && (
              <button
                type="button"
                className="sm ghost"
                onClick={() => onChange([...new Set([...values, ...readyIds])])}
              >
                {t(`Select ready (${readyIds.length})`, `全选就绪 (${readyIds.length})`)}
              </button>
            )}
            <span className="push" />
            {values.length > 0 && (
              <button type="button" className="sm ghost" onClick={() => onChange([])}>
                {t('Clear', '清空')}
              </button>
            )}
          </div>
          <div className="comboboxList">
            {filtered.map((a) => {
              const picked = selectedSet.has(a.id)
              const auto = isAutomated(a)
              const ch = channelFor(a.platform)
              const online = !!a.instance && onlineInstances.includes(a.instance)
              return (
                <button
                  type="button"
                  key={a.id}
                  role="option"
                  className="comboboxOption"
                  aria-selected={picked}
                  onClick={() => toggle(a.id)}
                >
                  <span className="comboboxCheckOption">
                    <span className={'comboboxBox' + (picked ? ' checked' : '')} aria-hidden>
                      {picked && <Check />}
                    </span>
                    <AccountName account={a} />
                  </span>
                  <span className="comboboxMeta">
                    <span className={'pill ' + (auto && online ? 'ok' : ch?.manual ? 'muted' : 'warn')}>
                      {ch?.manual
                        ? t('Manual', '手动')
                        : !a.instance
                          ? t('Unbound', '未绑定')
                          : online
                            ? t('Ready', '就绪')
                            : t('Offline', '离线')}
                    </span>
                  </span>
                </button>
              )
            })}
            {!filtered.length && (
              <div className="comboboxEmpty">
                <small>{t('No matching accounts', '没有匹配的账号')}</small>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

// Only read image bytes for options visible in the scrollable library menu.
function ImageOption({ id }: { id: string }) {
  const element = useRef<HTMLSpanElement>(null)
  const [visible, show] = useState(false)
  useEffect(() => {
    if (!window.IntersectionObserver) return
    const observer = new IntersectionObserver(([entry]) => show(entry.isIntersecting))
    observer.observe(element.current!)
    return () => observer.disconnect()
  }, [])
  return (
    <span className="imageOption" ref={element} aria-hidden>
      {visible ? <AssetThumbnail id={id} /> : <ImageIcon />}
    </span>
  )
}

export function MediaMultiCombobox({
  assets,
  values,
  onChange,
  imagesOnly = false,
  label,
  upward = imagesOnly,
  max = 12
}: {
  assets: Asset[]
  values: string[]
  onChange: (ids: string[]) => void
  imagesOnly?: boolean
  label?: string
  upward?: boolean
  max?: number
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const rootRef = useComboboxDismiss(open, () => setOpen(false))
  const searchRef = useRef<HTMLInputElement>(null)
  const listboxId = useId()

  useEffect(() => {
    if (open) searchRef.current?.focus({ preventScroll: true })
    else setQuery('')
  }, [open])

  const selectedSet = useMemo(() => new Set(values), [values])
  const selectedAssets = useMemo(
    () =>
      imagesOnly
        ? values.flatMap((id) => assets.filter((m) => m.id === id))
        : assets.filter((m) => selectedSet.has(m.id)),
    [assets, selectedSet, imagesOnly, values]
  )
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return assets
    return assets.filter((m) => m.name.toLowerCase().includes(q) || m.mime.toLowerCase().includes(q))
  }, [assets, query])

  function toggle(id: string) {
    if (selectedSet.has(id)) onChange(values.filter((x) => x !== id))
    else if (max === 1) {
      onChange([id])
      setOpen(false)
    } else if (values.length < max) onChange([...values, id])
  }

  return (
    <div className="combobox" ref={rootRef}>
      <button
        type="button"
        className="comboboxTrigger comboboxMultiTrigger"
        role="combobox"
        aria-label={
          label ?? (imagesOnly ? t('Reference images', '参考图片') : t('Attached media', '已附加素材'))
        }
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={listboxId}
        disabled={!assets.length}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="comboboxValue">
          {selectedAssets.length > 0 ? (
            <span className="comboboxTags">
              {selectedAssets.slice(0, 4).map((m) => (
                <span key={m.id} className="comboboxTag">
                  <Paperclip />
                  <span>{m.name}</span>
                  <span
                    role="button"
                    tabIndex={-1}
                    className="comboboxTagRemove"
                    aria-label={t('Remove ', '移除 ') + m.name}
                    onClick={(e) => {
                      e.stopPropagation()
                      toggle(m.id)
                    }}
                  >
                    <X />
                  </span>
                </span>
              ))}
              {selectedAssets.length > 4 && (
                <span className="pill muted">+{selectedAssets.length - 4}</span>
              )}
            </span>
          ) : (
            <span className="comboboxPlaceholder">
              {imagesOnly
                ? assets.length
                  ? t('Choose images from Assets…', '从素材库选择图片…')
                  : t(
                      'Import a PNG, JPEG or WebP in Assets or with Import take.',
                      '请从素材库或「导入片段」导入 PNG、JPEG 或 WebP。'
                    )
                : assets.length
                  ? t('Select media from workspace library…', '从素材库选择一个或多个文件…')
                  : t('No workspace media yet · click Import media', '暂无素材 · 请先点击导入素材')}
            </span>
          )}
        </span>
        {selectedAssets.length > 0 && <span className="pill muted">{selectedAssets.length}</span>}
        <ChevronDown className={'comboboxChevron' + (open ? ' open' : '')} aria-hidden />
      </button>

      {open && (
        <div
          className={upward ? 'comboboxMenu upward' : 'comboboxMenu'}
          role="listbox"
          aria-multiselectable="true"
          id={listboxId}
        >
          {(imagesOnly || assets.length > 3) && (
            <label className="search comboboxSearch">
              <Search />
              <input
                ref={searchRef}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={
                  imagesOnly
                    ? t('Search images…', '搜索图片…')
                    : t('Filter media files…', '搜索素材文件…')
                }
              />
            </label>
          )}
          <div className="comboboxList">
            {imagesOnly && !filtered.length && (
              <small>{t('No matching images', '没有匹配的图片')}</small>
            )}
            {filtered.map((m) => {
              const picked = selectedSet.has(m.id)
              return (
                <button
                  type="button"
                  key={m.id}
                  role="option"
                  className="comboboxOption"
                  aria-selected={picked}
                  disabled={!picked && max > 1 && values.length >= max}
                  onClick={() => toggle(m.id)}
                >
                  <span className="comboboxCheckOption">
                    <span className={'comboboxBox' + (picked ? ' checked' : '')} aria-hidden>
                      {picked && <Check />}
                    </span>
                    {imagesOnly && m.size < maxImageBytes ? <ImageOption id={m.id} /> : <Paperclip />}
                    <span>{m.name}</span>
                  </span>
                  <span className="comboboxMeta">
                    <small>{(m.size / 1048576).toFixed(1)} MB</small>
                  </span>
                </button>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}

export function ModelCombobox({
  provider,
  models,
  value,
  onChange
}: {
  provider: string
  models: ReadonlyArray<{ id: string; logo?: string }>
  value: string
  onChange: (id: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const rootRef = useComboboxDismiss(open, () => setOpen(false))
  const searchRef = useRef<HTMLInputElement>(null)
  const listboxId = useId()

  useEffect(() => {
    if (open) searchRef.current?.focus({ preventScroll: true })
    else setQuery('')
  }, [open])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return models
    return models.filter((m) => m.id.toLowerCase().includes(q))
  }, [models, query])

  const selected = models.find((m) => m.id === value)

  return (
    <div className="combobox" ref={rootRef}>
      <button
        type="button"
        className="comboboxTrigger"
        role="combobox"
        aria-label={t('Suggested models', '推荐模型')}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={listboxId}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="comboboxValue">
          {selected ? (
            <Model provider={provider} model={selected.id} icon={selected.logo} />
          ) : (
            <span className="comboboxPlaceholder">
              {t('Choose a suggested model…', '选择推荐模型…')}
            </span>
          )}
        </span>
        <ChevronDown className={'comboboxChevron' + (open ? ' open' : '')} aria-hidden />
      </button>

      {open && (
        <div className="comboboxMenu" role="listbox" id={listboxId}>
          {models.length > 3 && (
            <label className="search comboboxSearch">
              <Search />
              <input
                ref={searchRef}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('Filter models…', '搜索模型…')}
              />
            </label>
          )}
          <div className="comboboxList">
            {filtered.map((m) => (
              <button
                type="button"
                key={m.id}
                role="option"
                className="comboboxOption"
                aria-selected={value === m.id}
                onClick={() => {
                  onChange(m.id)
                  setOpen(false)
                }}
              >
                <Model provider={provider} model={m.id} icon={m.logo} />
                <span className="comboboxMeta">
                  {value === m.id && <Check className="comboboxCheck" aria-hidden />}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

export function ContentCombobox({
  sessions,
  value,
  onChange,
  ariaLabel
}: {
  sessions: ContentSessionSummary[]
  value: string
  onChange: (sessionId: string) => void
  ariaLabel?: string
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const rootRef = useComboboxDismiss(open, () => setOpen(false))
  const searchRef = useRef<HTMLInputElement>(null)
  const listboxId = useId()

  useEffect(() => {
    if (open) searchRef.current?.focus({ preventScroll: true })
    else setQuery('')
  }, [open])

  const readySessions = useMemo(
    () => sessions.filter((s) => s.messageCount > 0 || s.fileCount > 0),
    [sessions]
  )

  const filteredSessions = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return readySessions
    return readySessions.filter((s) => [s.title, s.excerpt].join(' ').toLowerCase().includes(q))
  }, [readySessions, query])

  const selectedSession = readySessions.find((s) => s.id === value)

  return (
    <div className="combobox" ref={rootRef}>
      <button
        type="button"
        className="comboboxTrigger"
        role="combobox"
        aria-label={ariaLabel || t('Content source', '待发内容')}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={listboxId}
        disabled={!readySessions.length}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="comboboxValue">
          {selectedSession ? (
            <span className="identity">
              <MessageSquare />
              <span>{selectedSession.title}</span>
              <small style={{ fontWeight: 400 }}>
                {selectedSession.messageCount} {t('msgs', '条')}
                {selectedSession.fileCount > 0
                  ? ` · ${selectedSession.fileCount} ${t('files', '文件')}`
                  : ''}
              </small>
            </span>
          ) : (
            <span className="comboboxPlaceholder">
              {readySessions.length
                ? t('Select a content chat session…', '选择一个对话内容…')
                : t(
                    'No content sessions yet · create a chat in Content',
                    '暂无对话内容 · 请先在“内容库”新建对话'
                  )}
            </span>
          )}
        </span>
        <ChevronDown className={'comboboxChevron' + (open ? ' open' : '')} aria-hidden />
      </button>

      {open && (
        <div className="comboboxMenu" role="listbox" id={listboxId}>
          {readySessions.length > 3 && (
            <label className="search comboboxSearch">
              <Search />
              <input
                ref={searchRef}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('Filter content sessions…', '搜索对话内容…')}
                aria-label={t('Filter content', '搜索内容')}
              />
            </label>
          )}
          <div className="comboboxList">
            {filteredSessions.map((s) => {
              const picked = value === s.id
              return (
                <button
                  type="button"
                  key={s.id}
                  role="option"
                  className="comboboxOption"
                  aria-selected={picked}
                  onClick={() => {
                    onChange(s.id)
                    setOpen(false)
                  }}
                >
                  <span className="identity">
                    <MessageSquare />
                    <span>{s.title}</span>
                  </span>
                  <span className="comboboxMeta">
                    <small>
                      {s.messageCount} {t('msgs', '条')}
                      {s.fileCount > 0 ? ` · ${s.fileCount} ${t('files', '文件')}` : ''} · {s.wordCount}{' '}
                      {t('words', '字')}
                    </small>
                    {picked && <Check className="comboboxCheck" aria-hidden />}
                  </span>
                </button>
              )
            })}
            {!filteredSessions.length && (
              <div className="comboboxEmpty">
                <small>{t('No matching content sessions', '没有匹配的对话内容')}</small>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function ArtifactKindIcon({ kind }: { kind: SessionArtifact['kind'] }) {
  if (kind === 'image') return <ImageIcon />
  if (kind === 'html') return <Globe />
  if (kind === 'code') return <Code2 />
  if (kind === 'markdown') return <FileText />
  return <File />
}

export function ArtifactMultiCombobox({
  artifacts,
  values,
  onChange,
  max = 24
}: {
  artifacts: SessionArtifact[]
  values: string[]
  onChange: (ids: string[]) => void
  max?: number
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const rootRef = useComboboxDismiss(open, () => setOpen(false))
  const searchRef = useRef<HTMLInputElement>(null)
  const listboxId = useId()

  useEffect(() => {
    if (open) searchRef.current?.focus({ preventScroll: true })
    else setQuery('')
  }, [open])

  const selectedSet = useMemo(() => new Set(values), [values])
  const selectedItems = useMemo(
    () => artifacts.filter((a) => selectedSet.has(a.id)),
    [artifacts, selectedSet]
  )
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return artifacts
    return artifacts.filter(
      (a) =>
        a.title.toLowerCase().includes(q) ||
        a.badge.toLowerCase().includes(q) ||
        a.kind.toLowerCase().includes(q)
    )
  }, [artifacts, query])

  function toggle(id: string) {
    if (selectedSet.has(id)) {
      onChange(values.filter((x) => x !== id))
    } else if (values.length < max) {
      onChange([...values, id])
    }
  }

  return (
    <div className="combobox" ref={rootRef}>
      <button
        type="button"
        className="comboboxTrigger multi"
        role="combobox"
        aria-label={t('Conversation artifacts', '会话产物')}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={listboxId}
        disabled={!artifacts.length}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="comboboxValue">
          {selectedItems.length > 0 ? (
            <span className="comboboxChips">
              {selectedItems.slice(0, 4).map((a) => (
                <span key={a.id} className="comboboxChip">
                  {a.file?.previewUrl ? (
                    <img src={a.file.previewUrl} alt="" className="comboboxThumb" />
                  ) : (
                    <ArtifactKindIcon kind={a.kind} />
                  )}
                  <span className="comboboxChipLabel">{a.title}</span>
                  <span
                    role="button"
                    tabIndex={-1}
                    className="comboboxChipRemove"
                    aria-label={t('Remove ', '移除 ') + a.title}
                    onClick={(e) => {
                      e.stopPropagation()
                      toggle(a.id)
                    }}
                  >
                    <X />
                  </span>
                </span>
              ))}
              {selectedItems.length > 4 && (
                <span className="pill muted">+{selectedItems.length - 4}</span>
              )}
            </span>
          ) : (
            <span className="comboboxPlaceholder">
              {artifacts.length
                ? t(
                    'Select conversation artifacts to publish…',
                    '选择要发布的会话产物（图片、草稿、文件）…'
                  )
                : t('No artifacts in this conversation yet', '该对话暂无产物')}
            </span>
          )}
        </span>
        {selectedItems.length > 0 && <span className="pill muted">{selectedItems.length}</span>}
        <ChevronDown className={'comboboxChevron' + (open ? ' open' : '')} aria-hidden />
      </button>

      {open && (
        <div className="comboboxMenu" role="listbox" aria-multiselectable="true" id={listboxId}>
          {artifacts.length > 3 && (
            <label className="search comboboxSearch">
              <Search />
              <input
                ref={searchRef}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('Filter artifacts…', '搜索会话产物…')}
                aria-label={t('Filter artifacts', '搜索会话产物')}
              />
            </label>
          )}
          <div className="comboboxQuickRow">
            <button
              type="button"
              className="sm ghost"
              onClick={() => onChange(artifacts.slice(0, max).map((a) => a.id))}
            >
              {t('Select all', '全选')} ({artifacts.length})
            </button>
            {values.length > 0 && (
              <button type="button" className="sm ghost" onClick={() => onChange([])}>
                {t('Clear', '清空')}
              </button>
            )}
          </div>
          <div className="comboboxList">
            {filtered.map((a) => {
              const picked = selectedSet.has(a.id)
              return (
                <button
                  type="button"
                  key={a.id}
                  role="option"
                  className="comboboxOption"
                  aria-selected={picked}
                  disabled={!picked && values.length >= max}
                  onClick={() => toggle(a.id)}
                >
                  <span className="comboboxCheckOption">
                    <span className={'comboboxBox' + (picked ? ' checked' : '')} aria-hidden>
                      {picked && <Check />}
                    </span>
                    {a.file?.previewUrl ? (
                      <img src={a.file.previewUrl} alt="" className="comboboxThumb" />
                    ) : (
                      <ArtifactKindIcon kind={a.kind} />
                    )}
                    <span className="comboboxArtifactTitle">{a.title}</span>
                  </span>
                  <span className="comboboxMeta">
                    <small>
                      {a.badge} · {a.meta}
                    </small>
                  </span>
                </button>
              )
            })}
            {!filtered.length && (
              <div className="comboboxEmpty">
                <small>{t('No matching artifacts', '没有匹配的产物')}</small>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

export function CoverPresetCombobox({
  value,
  onChange,
  compact = false,
  placement = 'down',
  align = 'start',
  ariaLabel
}: {
  value: string
  onChange: (presetId: string) => void
  compact?: boolean
  placement?: 'down' | 'up'
  align?: 'start' | 'end'
  ariaLabel?: string
}) {
  const { data } = state()
  const locale: 'en' | 'zh-CN' = data?.locale === 'zh-CN' ? 'zh-CN' : 'en'
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const rootRef = useComboboxDismiss(open, () => setOpen(false))
  const searchRef = useRef<HTMLInputElement>(null)
  const listboxId = useId()

  useEffect(() => {
    if (open) searchRef.current?.focus({ preventScroll: true })
    else setQuery('')
  }, [open])

  const selected = coverPresetFor(value)
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return COVER_PRESETS
    return COVER_PRESETS.filter(
      (p) =>
        p.id.toLowerCase().includes(q) ||
        p.name.en.toLowerCase().includes(q) ||
        p.name['zh-CN'].toLowerCase().includes(q) ||
        p.use.en.toLowerCase().includes(q) ||
        p.use['zh-CN'].toLowerCase().includes(q) ||
        `${p.width}x${p.height}`.includes(q) ||
        p.ratio.toLowerCase().includes(q)
    )
  }, [query])

  return (
    <div className={'combobox' + (compact ? ' comboboxCompact' : '')} ref={rootRef}>
      <button
        type="button"
        className={'comboboxTrigger' + (compact ? ' compact' : '')}
        role="combobox"
        aria-label={ariaLabel || t('Cover resolution preset', '封面分辨率规格')}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={listboxId}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="comboboxValue">
          {selected ? (
            <span className="identity">
              <ImageIcon style={{ width: 14, height: 14, flex: 'none' }} aria-hidden />
              <span>
                {selected.name[locale]} · {selected.width}×{selected.height}
              </span>
            </span>
          ) : (
            <span className="comboboxPlaceholder">
              {t('Select cover resolution…', '选择封面分辨率规格…')}
            </span>
          )}
        </span>
        <ChevronDown className={'comboboxChevron' + (open ? ' open' : '')} aria-hidden />
      </button>

      {open && (
        <div
          className={
            'comboboxMenu coverPresetMenu' +
            (placement === 'up' ? ' upward' : '') +
            (align === 'end' ? ' alignEnd' : '')
          }
          role="listbox"
          id={listboxId}
        >
          <label className="search comboboxSearch">
            <Search />
            <input
              ref={searchRef}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('Filter platform, ratio, or resolution…', '搜索平台、比例或分辨率…')}
              aria-label={t('Filter cover presets', '搜索封面规格')}
            />
          </label>
          <div className="comboboxList">
            {filtered.map((p) => {
              const picked = value === p.id
              return (
                <button
                  type="button"
                  key={p.id}
                  role="option"
                  className="comboboxOption coverPresetOption"
                  aria-selected={picked}
                  onClick={() => {
                    onChange(p.id)
                    setOpen(false)
                  }}
                >
                  <span className="coverPresetOptionText">
                    <span className="coverPresetOptionTitle">{p.name[locale]}</span>
                    <small>{p.use[locale]}</small>
                  </span>
                  <span className="comboboxMeta coverPresetMeta">
                    <span className="coverPresetSpec">
                      <span className="coverPresetDims">
                        {p.width}×{p.height}
                      </span>
                      <small className="coverPresetRatio">{p.ratio}</small>
                    </span>
                    {picked && <Check className="comboboxCheck" aria-hidden />}
                  </span>
                </button>
              )
            })}
            {!filtered.length && (
              <div className="comboboxEmpty">
                <small>{t('No matching cover preset', '没有匹配的封面规格')}</small>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

export function CoverCombobox({
  covers,
  platform,
  value,
  onChange,
  ariaLabel
}: {
  covers: SessionCover[]
  platform: string
  value: string
  onChange: (coverId: string) => void
  ariaLabel?: string
}) {
  const { data } = state()
  const locale: 'en' | 'zh-CN' = data?.locale === 'zh-CN' ? 'zh-CN' : 'en'
  const [open, setOpen] = useState(false)
  const rootRef = useComboboxDismiss(open, () => setOpen(false))
  const listboxId = useId()
  const recommendedIds = useMemo(
    () => new Set(platformCoverPresets(platform).map((p) => p.id)),
    [platform]
  )
  const selected = covers.find((c) => c.id === value)
  const selectedPreset = selected ? coverPresetFor(selected.presetId) : undefined

  return (
    <div className="combobox" ref={rootRef}>
      <button
        type="button"
        className="comboboxTrigger"
        role="combobox"
        aria-label={ariaLabel || t('Platform cover', '平台封面')}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={listboxId}
        disabled={!covers.length}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="comboboxValue">
          {selected ? (
            <span className="identity">
              {selected.previewUrl ? (
                <img src={selected.previewUrl} alt="" className="comboboxThumb" />
              ) : (
                <ImageIcon style={{ width: 14, height: 14, flex: 'none' }} aria-hidden />
              )}
              <span>
                {selectedPreset ? selectedPreset.name[locale] : selected.name} ·{' '}
                {selected.width > 0 ? `${selected.width}×${selected.height}` : selected.name}
              </span>
            </span>
          ) : (
            <span className="comboboxPlaceholder">
              {covers.length
                ? t('No cover selected', '不使用封面')
                : t('No covers in this session yet', '当前会话暂无封面')}
            </span>
          )}
        </span>
        <ChevronDown className={'comboboxChevron' + (open ? ' open' : '')} aria-hidden />
      </button>

      {open && (
        <div className="comboboxMenu" role="listbox" id={listboxId}>
          <div className="comboboxList">
            <button
              type="button"
              role="option"
              className="comboboxOption"
              aria-selected={!value}
              onClick={() => {
                onChange('')
                setOpen(false)
              }}
            >
              <span>{t('No cover', '不使用封面')}</span>
              <span className="comboboxMeta">
                {!value && <Check className="comboboxCheck" aria-hidden />}
              </span>
            </button>
            {covers.map((c) => {
              const preset = coverPresetFor(c.presetId)
              const picked = value === c.id
              const rec = recommendedIds.has(c.presetId)
              return (
                <button
                  type="button"
                  key={c.id}
                  role="option"
                  className="comboboxOption"
                  aria-selected={picked}
                  onClick={() => {
                    onChange(c.id)
                    setOpen(false)
                  }}
                >
                  <span className="identity">
                    {c.previewUrl ? (
                      <img src={c.previewUrl} alt="" className="comboboxThumb" />
                    ) : (
                      <ImageIcon style={{ width: 14, height: 14, flex: 'none' }} aria-hidden />
                    )}
                    <span className="coverPresetOptionText">
                      <span>{preset ? preset.name[locale] : c.name}</span>
                      <small>{c.name}</small>
                    </span>
                  </span>
                  <span className="comboboxMeta">
                    {rec && <span className="pill ok">{t('Recommended', '推荐')}</span>}
                    <small>
                      {c.width > 0
                        ? `${c.width}×${c.height}`
                        : preset
                          ? `${preset.width}×${preset.height}`
                          : ''}
                    </small>
                    {picked && <Check className="comboboxCheck" aria-hidden />}
                  </span>
                </button>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}

export function PlatformMultiCombobox({
  platformIds,
  values,
  onChange,
  ariaLabel
}: {
  platformIds: string[]
  values: string[]
  onChange: (ids: string[]) => void
  ariaLabel?: string
}) {
  const locale = state((s) => s.data?.locale ?? 'en')
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const rootRef = useComboboxDismiss(open, () => setOpen(false))
  const searchRef = useRef<HTMLInputElement>(null)
  const listboxId = useId()

  useEffect(() => {
    if (open) searchRef.current?.focus({ preventScroll: true })
    else setQuery('')
  }, [open])

  const options = useMemo(
    () =>
      platformIds
        .map((id) => platforms.find((p) => p.id === id))
        .filter((p): p is (typeof platforms)[number] => !!p),
    [platformIds]
  )
  const selectedSet = useMemo(() => new Set(values), [values])
  const selectedOptions = useMemo(
    () => options.filter((p) => selectedSet.has(p.id)),
    [options, selectedSet]
  )
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return options
    return options.filter((p) =>
      [p.id, p.name.en, p.name['zh-CN'], ...(p.aliases ?? [])].join(' ').toLowerCase().includes(q)
    )
  }, [options, query])

  function toggle(id: string) {
    onChange(selectedSet.has(id) ? values.filter((x) => x !== id) : [...values, id])
  }

  return (
    <div className="combobox" ref={rootRef}>
      <button
        type="button"
        className="comboboxTrigger comboboxMultiTrigger"
        role="combobox"
        aria-label={ariaLabel || t('Platforms', '适用平台')}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={listboxId}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="comboboxValue">
          {selectedOptions.length > 0 ? (
            <span className="comboboxTags">
              {selectedOptions.map((p) => (
                <span key={p.id} className="comboboxTag">
                  <AccountName platform={p.id} />
                  <span
                    role="button"
                    tabIndex={-1}
                    className="comboboxTagRemove"
                    aria-label={t('Remove ', '移除 ') + p.name[locale]}
                    onClick={(e) => {
                      e.stopPropagation()
                      toggle(p.id)
                    }}
                  >
                    <X />
                  </span>
                </span>
              ))}
            </span>
          ) : (
            <span className="comboboxPlaceholder">
              {t('All platforms (or select specific platforms…)', '全部平台（或选择指定平台…）')}
            </span>
          )}
        </span>
        {selectedOptions.length > 0 && <span className="pill muted">{selectedOptions.length}</span>}
        <ChevronDown className={'comboboxChevron' + (open ? ' open' : '')} aria-hidden />
      </button>

      {open && (
        <div className="comboboxMenu" role="listbox" aria-multiselectable="true" id={listboxId}>
          <label className="search comboboxSearch">
            <Search />
            <input
              ref={searchRef}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('Filter platforms…', '搜索平台…')}
              aria-label={t('Filter platforms', '搜索平台')}
            />
          </label>
          <div className="comboboxMenuBar">
            <button
              type="button"
              className="sm ghost"
              onClick={() => onChange(options.map((p) => p.id))}
            >
              {t(`Select all (${options.length})`, `全选 (${options.length})`)}
            </button>
            <span className="push" />
            {values.length > 0 && (
              <button type="button" className="sm ghost" onClick={() => onChange([])}>
                {t('Clear', '清空')}
              </button>
            )}
          </div>
          <div className="comboboxList">
            {filtered.map((p) => {
              const picked = selectedSet.has(p.id)
              return (
                <button
                  type="button"
                  key={p.id}
                  role="option"
                  className="comboboxOption"
                  aria-selected={picked}
                  onClick={() => toggle(p.id)}
                >
                  <AccountName platform={p.id} />
                  <span className="comboboxMeta">
                    {picked && <Check className="comboboxCheck" aria-hidden />}
                  </span>
                </button>
              )
            })}
            {!filtered.length && (
              <div className="comboboxEmpty">
                <small>{t('No matching platforms', '没有匹配的平台')}</small>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

export function PlatformCombobox({
  platformIds,
  value,
  onChange,
  ariaLabel
}: {
  platformIds: string[]
  value: string
  onChange: (id: string) => void
  ariaLabel?: string
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const rootRef = useComboboxDismiss(open, () => setOpen(false))
  const searchRef = useRef<HTMLInputElement>(null)
  const listboxId = useId()

  useEffect(() => {
    if (open) searchRef.current?.focus({ preventScroll: true })
    else setQuery('')
  }, [open])

  const options = useMemo(
    () =>
      platformIds
        .map((id) => platforms.find((p) => p.id === id))
        .filter((p): p is (typeof platforms)[number] => !!p),
    [platformIds]
  )
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return options
    return options.filter((p) =>
      [p.id, p.name.en, p.name['zh-CN'], ...(p.aliases ?? [])].join(' ').toLowerCase().includes(q)
    )
  }, [options, query])

  return (
    <div className="combobox" ref={rootRef}>
      <button
        type="button"
        className="comboboxTrigger"
        role="combobox"
        aria-label={ariaLabel || t('Platform', '平台')}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={listboxId}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="comboboxValue">
          {value ? (
            <AccountName platform={value} />
          ) : (
            <span className="comboboxPlaceholder">{t('Select platform…', '选择平台…')}</span>
          )}
        </span>
        <ChevronDown className={'comboboxChevron' + (open ? ' open' : '')} aria-hidden />
      </button>

      {open && (
        <div className="comboboxMenu" role="listbox" id={listboxId}>
          <label className="search comboboxSearch">
            <Search />
            <input
              ref={searchRef}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('Filter platforms…', '搜索平台…')}
              aria-label={t('Filter platforms', '搜索平台')}
            />
          </label>
          <div className="comboboxList">
            {filtered.map((p) => {
              const picked = value === p.id
              return (
                <button
                  type="button"
                  key={p.id}
                  role="option"
                  className="comboboxOption"
                  aria-selected={picked}
                  onClick={() => {
                    onChange(p.id)
                    setOpen(false)
                  }}
                >
                  <AccountName platform={p.id} />
                  <span className="comboboxMeta">
                    {picked && <Check className="comboboxCheck" aria-hidden />}
                  </span>
                </button>
              )
            })}
            {!filtered.length && (
              <div className="comboboxEmpty">
                <small>{t('No matching platforms', '没有匹配的平台')}</small>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

export function OptionCombobox({
  options,
  value,
  onChange,
  ariaLabel
}: {
  options: Array<{ id: string; label: string; meta?: string }>
  value: string
  onChange: (id: string) => void
  ariaLabel: string
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const rootRef = useComboboxDismiss(open, () => setOpen(false))
  const listboxId = useId()
  const q = query.trim().toLowerCase()
  const filtered = options.filter((o) => o.label.toLowerCase().includes(q))
  return (
    <div className="combobox" ref={rootRef}>
      <button
        type="button"
        className="comboboxTrigger"
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={listboxId}
        onClick={() => {
          setQuery('')
          setOpen((v) => !v)
        }}
      >
        <span className="comboboxValue">{options.find((o) => o.id === value)?.label}</span>
        <ChevronDown className={'comboboxChevron' + (open ? ' open' : '')} aria-hidden />
      </button>
      {open && (
        <div className="comboboxMenu" role="listbox" id={listboxId}>
          {options.length > 5 && (
            <label className="search comboboxSearch">
              <Search />
              <input
                type="search"
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('Filter…', '搜索…')}
                aria-label={t('Filter options', '搜索选项')}
              />
            </label>
          )}
          <div className="comboboxList">
            {filtered.map((o) => (
              <button
                type="button"
                key={o.id}
                role="option"
                className="comboboxOption"
                aria-selected={o.id === value}
                onClick={() => {
                  onChange(o.id)
                  setOpen(false)
                }}
              >
                <span>{o.label}</span>
                <span className="comboboxMeta">
                  {o.meta && <small>{o.meta}</small>}
                  {o.id === value && <Check className="comboboxCheck" aria-hidden />}
                </span>
              </button>
            ))}
            {!filtered.length && (
              <div className="comboboxEmpty">
                <small>{t('No matches', '没有匹配项')}</small>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
