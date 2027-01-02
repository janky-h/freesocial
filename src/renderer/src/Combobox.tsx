import { useEffect, useId, useMemo, useRef, useState } from 'react'
import {
  Check,
  ChevronDown,
  Code2,
  Cpu,
  File,
  FileText,
  Gauge,
  Globe,
  Image as ImageIcon,
  MessageSquare,
  Paperclip,
  Plus,
  Search,
  X
} from 'lucide-react'
import { providers, tools } from '../../shared/catalog'
import { agentFor, SAFE_MODEL_RE } from '../../shared/agents'
import { channelFor } from '../../shared/channels'
import { call, go, state, t } from './state'
import { AccountName, DS, Model, ProfileName, Tool } from './Identity'
import type { Account, Asset, BrowserStatus } from '../../shared/types'
import type { ContentSessionSummary } from '../../features/content'
import type { AgentModelLevel, AgentModelsResult } from '../../features/setup/models'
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
  const { data, agentResults, agentScan } = state()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const rootRef = useComboboxDismiss(open, () => setOpen(false))
  const searchRef = useRef<HTMLInputElement>(null)
  const listboxId = useId()

  useEffect(() => {
    if (open) searchRef.current?.focus({ preventScroll: true })
    else setQuery('')
  }, [open])

  const options = useMemo<EngineOption[]>(() => {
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

export function AgentModelCombobox({
  agentId,
  value,
  onChange,
  onLoaded,
  placement = 'up'
}: {
  agentId: string
  value: string
  onChange: (model: string) => void
  onLoaded?: (info: AgentModelsResult | null) => void
  placement?: 'down' | 'up'
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [info, setInfo] = useState<AgentModelsResult | null>(null)
  const rootRef = useComboboxDismiss(open, () => setOpen(false))
  const searchRef = useRef<HTMLInputElement>(null)
  const listboxId = useId()

  useEffect(() => {
    let active = true
    setInfo(null)
    onLoaded?.(null)
    void call('agent.models', { id: agentId })
      .then((res) => {
        if (!active) return
        setInfo(res)
        onLoaded?.(res)
      })
      .catch(() => {
        if (!active) return
        const empty: AgentModelsResult = { agentId, defaultModel: null, models: [], source: null }
        setInfo(empty)
        onLoaded?.(empty)
      })
    return () => {
      active = false
    }
  }, [agentId])

  useEffect(() => {
    if (open) searchRef.current?.focus({ preventScroll: true })
    else setQuery('')
  }, [open])

  const discovered = useMemo(() => {
    const base = info?.models ?? []
    if (value && !base.some((m) => m.id === value)) {
      return [{ id: value, name: value }, ...base]
    }
    return base
  }, [info, value])

  const trimmed = query.trim()
  const filtered = useMemo(() => {
    const q = trimmed.toLowerCase()
    if (!q) return discovered
    return discovered.filter((m) => m.id.toLowerCase().includes(q) || m.name.toLowerCase().includes(q))
  }, [discovered, trimmed])

  const canUseCustom =
    !!trimmed && SAFE_MODEL_RE.test(trimmed) && !discovered.some((m) => m.id === trimmed)

  const selectedOption = discovered.find((m) => m.id === value)
  const defaultOption = info?.defaultModel
    ? discovered.find((m) => m.id === info.defaultModel)
    : undefined
  const triggerLabel = value
    ? selectedOption?.name || value
    : defaultOption?.name || info?.defaultModel || t('Default model', '默认模型')

  return (
    <div className="combobox comboboxCompact" ref={rootRef}>
      <button
        type="button"
        className="comboboxTrigger compact"
        role="combobox"
        aria-label={t('Model', '模型')}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={listboxId}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="comboboxValue">
          <span className="identity">
            <Cpu style={{ width: 14, height: 14, flex: 'none' }} aria-hidden />
            <span>{triggerLabel}</span>
          </span>
        </span>
        <ChevronDown className={'comboboxChevron' + (open ? ' open' : '')} aria-hidden />
      </button>

      {open && (
        <div
          className={'comboboxMenu alignEnd' + (placement === 'up' ? ' upward' : '')}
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
              placeholder={t('Filter or type model ID…', '搜索或输入模型 ID…')}
              aria-label={t('Filter or enter model ID', '搜索或输入模型 ID')}
            />
          </label>
          <div className="comboboxList">
            {!trimmed && (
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
                <span>{t('Agent default', '跟随智能体默认')}</span>
                <span className="comboboxMeta">
                  {info?.defaultModel && <small>{info.defaultModel}</small>}
                  {!value && <Check className="comboboxCheck" aria-hidden />}
                </span>
              </button>
            )}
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
                <span>{m.name}</span>
                <span className="comboboxMeta">
                  {m.name !== m.id && <small>{m.id}</small>}
                  {value === m.id && <Check className="comboboxCheck" aria-hidden />}
                </span>
              </button>
            ))}
            {canUseCustom && (
              <button
                type="button"
                role="option"
                className="comboboxOption"
                aria-selected={value === trimmed}
                onClick={() => {
                  onChange(trimmed)
                  setOpen(false)
                }}
              >
                <span>
                  {t('Use model: ', '使用模型：')}
                  <b>{trimmed}</b>
                </span>
              </button>
            )}
            {!filtered.length && !canUseCustom && (
              <div className="comboboxEmpty">
                <small>
                  {info === null
                    ? t('Loading models…', '正在加载模型列表…')
                    : discovered.length
                      ? t('No matching model', '没有匹配的模型')
                      : t(
                          'No local model list detected on this machine. Uses agent default, or type a model ID above.',
                          '本机未检测到该智能体的本地模型列表，将使用默认模型或在上方手动输入模型 ID。'
                        )}
                </small>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

export function AgentLevelCombobox({
  levels,
  defaultLevel,
  value,
  onChange,
  placement = 'up'
}: {
  levels: AgentModelLevel[]
  defaultLevel?: string | null
  value: string
  onChange: (level: string) => void
  placement?: 'down' | 'up'
}) {
  const [open, setOpen] = useState(false)
  const rootRef = useComboboxDismiss(open, () => setOpen(false))
  const listboxId = useId()

  const activeItem = levels.find((l) => l.id === value)
  const defaultItem = defaultLevel ? levels.find((l) => l.id === defaultLevel) : undefined
  const triggerLabel = activeItem?.label || defaultItem?.label || value || t('Default', '默认')

  return (
    <div className="combobox comboboxCompact" ref={rootRef}>
      <button
        type="button"
        className="comboboxTrigger compact"
        role="combobox"
        aria-label={t('Reasoning level', '推理强度')}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={listboxId}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="comboboxValue">
          <span className="identity">
            <Gauge style={{ width: 14, height: 14, flex: 'none' }} aria-hidden />
            <span>{triggerLabel}</span>
          </span>
        </span>
        <ChevronDown className={'comboboxChevron' + (open ? ' open' : '')} aria-hidden />
      </button>

      {open && (
        <div
          className={'comboboxMenu alignEnd' + (placement === 'up' ? ' upward' : '')}
          role="listbox"
          id={listboxId}
        >
          <div className="comboboxList">
            {levels.map((lvl) => {
              const picked = value ? value === lvl.id : defaultLevel === lvl.id
              return (
                <button
                  type="button"
                  key={lvl.id}
                  role="option"
                  className="comboboxOption"
                  aria-selected={picked}
                  title={lvl.description}
                  onClick={() => {
                    onChange(lvl.id)
                    setOpen(false)
                  }}
                >
                  <span>{lvl.label}</span>
                  <span className="comboboxMeta">
                    {defaultLevel === lvl.id && <small>{t('Default', '默认')}</small>}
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

export function MediaMultiCombobox({
  assets,
  values,
  onChange,
  max = 12
}: {
  assets: Asset[]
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
  const selectedAssets = useMemo(
    () => assets.filter((m) => selectedSet.has(m.id)),
    [assets, selectedSet]
  )
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return assets
    return assets.filter((m) => m.name.toLowerCase().includes(q) || m.mime.toLowerCase().includes(q))
  }, [assets, query])

  function toggle(id: string) {
    if (selectedSet.has(id)) onChange(values.filter((x) => x !== id))
    else if (values.length < max) onChange([...values, id])
  }

  return (
    <div className="combobox" ref={rootRef}>
      <button
        type="button"
        className="comboboxTrigger comboboxMultiTrigger"
        role="combobox"
        aria-label={t('Attached media', '已附加素材')}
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
              {assets.length
                ? t('Select media from workspace library…', '从素材库选择一个或多个文件…')
                : t('No workspace media yet · click Import media', '暂无素材 · 请先点击导入素材')}
            </span>
          )}
        </span>
        {selectedAssets.length > 0 && <span className="pill muted">{selectedAssets.length}</span>}
        <ChevronDown className={'comboboxChevron' + (open ? ' open' : '')} aria-hidden />
      </button>

      {open && (
        <div className="comboboxMenu" role="listbox" aria-multiselectable="true" id={listboxId}>
          {assets.length > 3 && (
            <label className="search comboboxSearch">
              <Search />
              <input
                ref={searchRef}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('Filter media files…', '搜索素材文件…')}
              />
            </label>
          )}
          <div className="comboboxList">
            {filtered.map((m) => {
              const picked = selectedSet.has(m.id)
              return (
                <button
                  type="button"
                  key={m.id}
                  role="option"
                  className="comboboxOption"
                  aria-selected={picked}
                  disabled={!picked && values.length >= max}
                  onClick={() => toggle(m.id)}
                >
                  <span className="comboboxCheckOption">
                    <span className={'comboboxBox' + (picked ? ' checked' : '')} aria-hidden>
                      {picked && <Check />}
                    </span>
                    <Paperclip />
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
