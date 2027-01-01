import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Check, ChevronDown, Search } from 'lucide-react'
import { tools } from '../../shared/catalog'
import { agentFor } from '../../shared/agents'
import { state, t } from './state'
import { DS, ProfileName, Tool } from './Identity'
import type { BrowserStatus } from '../../shared/types'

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

export function EngineCombobox({
  value,
  onChange,
  ariaLabel
}: {
  value: string
  onChange: (id: string) => void
  ariaLabel?: string
}) {
  const { data, agentResults, agentScan } = state()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const rootRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const listboxId = useId()

  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: Event) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false)
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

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
    const models: EngineOption[] = data.profiles.map((profile) => ({
      kind: 'profile' as const,
      id: profile.id,
      label: `${profile.provider} ${profile.model}`,
      disabled: false,
      ready: true,
      profile
    }))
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
    <div className="combobox" ref={rootRef}>
      <button
        type="button"
        className="comboboxTrigger"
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
              {t('Select local agent or model…', '选择本地智能体或模型…')}
            </span>
          )}
        </span>
        <ChevronDown className={'comboboxChevron' + (open ? ' open' : '')} aria-hidden />
      </button>

      {open && (
        <div className="comboboxMenu" role="listbox" id={listboxId}>
          {options.length > 4 && (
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
  const rootRef = useRef<HTMLDivElement>(null)
  const listboxId = useId()

  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: Event) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false)
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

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
