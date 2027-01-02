import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown, ChevronLeft, ChevronRight, Gauge, Search, Settings2 } from 'lucide-react'
import type { AgentModelLevel } from '../../features/setup/models'
import { agentFor, SAFE_MODEL_RE } from '../../shared/agents'
import { modelSettings, useAgentModels, type useChatChoice, type Choice } from './chatChoice'
import { useEngineOptions } from './Combobox'
import { LocalModel, Model, ProfileName, Tool } from './Identity'
import { go, t } from './state'

type Path = { agent: string; model?: string }

const levelNames: Record<string, string> = {
  minimal: '最低',
  low: '低',
  medium: '中',
  high: '高',
  xhigh: '超高',
  max: '最大',
  ultra: '极高',
  persistent: '持续'
}
function levelLabel(level: AgentModelLevel) {
  return t(level.label, levelNames[level.id] || level.label)
}

function Row({
  children,
  selected,
  branch,
  hint,
  disabled,
  title,
  choose
}: {
  children: ReactNode
  selected: boolean
  branch?: boolean
  hint?: string
  disabled?: boolean
  title?: string
  choose: () => void
}) {
  return (
    <button
      type="button"
      className="comboboxOption"
      aria-current={selected}
      data-branch={branch || undefined}
      disabled={disabled}
      title={title}
      onClick={choose}
    >
      {children}
      <span className="comboboxMeta">
        {hint && <small>{hint}</small>}
        {selected && <Check aria-hidden />}
        {branch && <ChevronRight aria-hidden />}
      </span>
    </button>
  )
}

export function ChatEngineMenu({
  selection,
  onChange
}: {
  selection: ReturnType<typeof useChatChoice>
  onChange: (choice: Choice) => void
}) {
  const { choice, current, level } = selection
  const options = useEngineOptions()
  const [path, setPath] = useState<Path | null>(null)
  const [query, setQuery] = useState('')
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const menuId = useId()
  const open = path !== null
  const agent = path?.agent || ''
  const pickingLevel = path?.model !== undefined
  const sameAgent = agent === choice.engine
  const preview = useAgentModels(sameAgent ? '' : agent)
  const info = sameAgent ? choice.info : preview
  const pending = modelSettings(info, path?.model || '')
  const tool = agentFor(agent)
  const selectedTool = agentFor(choice.engine)
  const profile = options.find((o) => o.id === choice.engine && o.kind === 'profile')
  const available = options.some((o) => o.id === agent && !o.disabled)
  const label = t('Chat agent or LLM', '创作智能体或模型')
  const heading = pickingLevel ? t('Reasoning level', '推理强度') : tool ? t('Model', '模型') : label
  const search = tool
    ? t('Filter or enter model ID', '搜索或输入模型 ID')
    : t('Filter agents or models', '搜索智能体或模型')
  const summary = [
    selectedTool?.name,
    selectedTool && (current.name || t('Default model', '默认模型')),
    level && levelLabel(level),
    profile?.kind === 'profile' && profile.profile.model
  ]
    .filter(Boolean)
    .join(' / ')
  const term = query.trim()
  const matches = (s: string) => s.toLowerCase().includes(term.toLowerCase())
  const filtered = options.filter((o) => matches(o.label + ' ' + o.id))
  const agents = filtered.filter((o) => o.kind === 'agent')
  const profiles = filtered.filter((o) => o.kind === 'profile')
  const models = [...(info?.models ?? [])]
  if (sameAgent && choice.model && !models.some((m) => m.id === choice.model)) {
    models.unshift({ id: choice.model, name: choice.model })
  }
  const visible = models.filter((m) => matches(m.id + ' ' + m.name))
  const custom = SAFE_MODEL_RE.test(term) && !models.some((m) => m.id === term)

  function navigate(next: Path | null) {
    setQuery('')
    setPath(next)
    if (!next) trigger.current?.focus({ preventScroll: true })
  }
  function back() {
    navigate(pickingLevel ? { agent } : { agent: '' })
  }
  function select(model: string, effort?: string) {
    if (!available || !info) return
    if (effort === undefined && modelSettings(info, model).levels.length) {
      navigate({ agent, model })
      return
    }
    onChange({ engine: agent, model, effort: effort ?? '', info })
    navigate(null)
  }

  useLayoutEffect(() => {
    if (!open || !panel.current || !trigger.current) return
    const menu = panel.current
    const button = trigger.current
    function position() {
      const rect = button.getBoundingClientRect()
      const above = rect.top - 16
      const below = window.innerHeight - rect.bottom - 16
      const up = above > below
      menu.style.maxHeight = Math.max(0, up ? above : below) + 'px'
      menu.style.left =
        Math.max(8, Math.min(rect.right, window.innerWidth - 8) - menu.offsetWidth) + 'px'
      menu.style.top = up ? 'auto' : rect.bottom + 6 + 'px'
      menu.style.bottom = up ? window.innerHeight - rect.top + 6 + 'px' : 'auto'
    }
    function dismiss(event: Event) {
      const target = event.target as Node
      if (!menu.contains(target) && !button.contains(target)) setPath(null)
    }
    position()
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('focusin', dismiss)
    window.addEventListener('resize', position)
    window.addEventListener('scroll', position, true)
    return () => {
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('focusin', dismiss)
      window.removeEventListener('resize', position)
      window.removeEventListener('scroll', position, true)
    }
  }, [open])

  useLayoutEffect(() => {
    if (!path) return
    const menu = panel.current
    const target =
      menu?.querySelector<HTMLElement>('input, .comboboxOption[aria-current=true]') ??
      menu?.querySelector<HTMLElement>('.comboboxOption:enabled')
    target?.focus({ preventScroll: true })
    menu?.querySelector('[aria-current=true]')?.scrollIntoView?.({ block: 'nearest' })
  }, [path])

  function keyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.nativeEvent.isComposing) return
    const input = e.target instanceof HTMLInputElement
    if (e.key === 'Escape') navigate(null)
    else if (e.key === 'ArrowLeft' && agent && (!input || !query)) back()
    else if (
      e.key === 'ArrowRight' &&
      e.target instanceof HTMLButtonElement &&
      e.target.dataset.branch
    ) {
      e.target.click()
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || (input && e.key === 'Enter')) {
      const rows = Array.from(
        e.currentTarget.querySelectorAll<HTMLButtonElement>('.comboboxOption:enabled')
      )
      const index = rows.indexOf(e.target as HTMLButtonElement)
      if (e.key === 'Enter') rows[0]?.click()
      else if (e.key === 'ArrowDown') (rows[index + 1] ?? rows[0])?.focus()
      else (index > 0 ? rows[index - 1] : rows.at(-1))?.focus()
    } else return
    e.preventDefault()
    e.stopPropagation()
  }

  return (
    <>
      <button
        type="button"
        ref={trigger}
        className="comboboxTrigger compact chatEnginePicker"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={[label, summary].filter(Boolean).join(', ')}
        title={summary || label}
        onClick={() => navigate(open ? null : { agent: '' })}
      >
        {selectedTool ? (
          <>
            <Tool item={selectedTool} />
            <span className="choiceDivider" aria-hidden>
              /
            </span>
            {current.id && current.name ? (
              <LocalModel id={current.id} name={current.name} />
            ) : (
              t('Default model', '默认模型')
            )}
            {level && (
              <>
                <span className="choiceDivider" aria-hidden>
                  /
                </span>
                {levelLabel(level)}
              </>
            )}
          </>
        ) : profile?.kind === 'profile' ? (
          <Model model={profile.profile.model} provider={profile.profile.provider} />
        ) : (
          t('Agent / Model', '智能体 / 模型')
        )}
        <ChevronDown className={'comboboxChevron' + (open ? ' open' : '')} aria-hidden />
      </button>
      {path &&
        createPortal(
          <div
            ref={panel}
            role="dialog"
            id={menuId}
            aria-label={heading}
            className="comboboxMenu chatEngineMenu"
            onKeyDown={keyDown}
          >
            {tool && (
              <div className="choicePath">
                <button type="button" className="iconBtn" aria-label={t('Back', '返回')} onClick={back}>
                  <ChevronLeft />
                </button>
                <Tool item={tool} />
                {pickingLevel && pending.id && pending.name && (
                  <>
                    <ChevronRight aria-hidden />
                    <LocalModel id={pending.id} name={pending.name} />
                  </>
                )}
              </div>
            )}
            {!pickingLevel && (
              <label className="search comboboxSearch">
                <Search aria-hidden />
                <input
                  type="search"
                  aria-label={search}
                  placeholder={search + '…'}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </label>
            )}
            <div className="comboboxList" key={heading}>
              {!tool ? (
                <>
                  {!!agents.length && (
                    <div className="comboboxGroupLabel">{t('Local agents', '本地智能体')}</div>
                  )}
                  {agents.map((o) => (
                    <Row
                      key={o.id}
                      selected={choice.engine === o.id}
                      branch
                      disabled={o.disabled}
                      hint={!o.ready ? t('Setup needed', '需配置') : undefined}
                      choose={() => navigate({ agent: o.id })}
                    >
                      <Tool item={o.tool} />
                    </Row>
                  ))}
                  {!!profiles.length && (
                    <div className="comboboxGroupLabel">
                      {t('Configured LLM models', '已配置的模型')}
                    </div>
                  )}
                  {profiles.map((o) => (
                    <Row
                      key={o.id}
                      selected={choice.engine === o.id}
                      choose={() => {
                        onChange({ engine: o.id, model: '', effort: '' })
                        navigate(null)
                      }}
                    >
                      <ProfileName p={o.profile} />
                    </Row>
                  ))}
                  {!filtered.length && (
                    <small className="comboboxEmpty">
                      {options.length
                        ? t('No matching agent or model', '没有匹配的智能体或模型')
                        : t('No agents or models configured', '尚未配置智能体或模型')}
                    </small>
                  )}
                </>
              ) : !available || !info ? (
                <small role="status" className="comboboxEmpty">
                  {available
                    ? t('Loading models…', '正在加载模型…')
                    : t('Agent unavailable', '智能体不可用')}
                </small>
              ) : pickingLevel ? (
                <>
                  <div className="comboboxGroupLabel">{heading}</div>
                  {!pending.fallback && (
                    <Row
                      selected={sameAgent && path.model === choice.model && !level}
                      choose={() => select(path.model ?? '', '')}
                    >
                      <span>{t('Agent default', '跟随智能体默认')}</span>
                    </Row>
                  )}
                  {pending.levels.map((l) => (
                    <Row
                      key={l.id}
                      title={l.description}
                      selected={sameAgent && path.model === choice.model && level?.id === l.id}
                      hint={pending.fallback?.id === l.id ? t('Default', '默认') : undefined}
                      choose={() => select(path.model ?? '', l.id)}
                    >
                      <span className="identity">
                        <Gauge aria-hidden />
                        {levelLabel(l)}
                      </span>
                    </Row>
                  ))}
                </>
              ) : (
                <>
                  {!term && (
                    <Row
                      selected={sameAgent && !choice.model}
                      branch={!!pending.levels.length}
                      choose={() => select('')}
                    >
                      <span>{t('Agent default', '跟随智能体默认')}</span>
                      {pending.id && pending.name && <LocalModel id={pending.id} name={pending.name} />}
                    </Row>
                  )}
                  {visible.map((m) => (
                    <Row
                      key={m.id}
                      selected={sameAgent && choice.model === m.id}
                      title={m.id}
                      branch={!!m.levels?.length}
                      choose={() => select(m.id)}
                    >
                      <LocalModel id={m.id} name={m.name} />
                    </Row>
                  ))}
                  {custom && (
                    <Row
                      selected={false}
                      hint={t('Use custom ID', '使用自定义 ID')}
                      choose={() => select(term)}
                    >
                      <LocalModel id={term} name={term} />
                    </Row>
                  )}
                  {!visible.length && !custom && (
                    <small className="comboboxEmpty">
                      {term
                        ? t('No matching model', '没有匹配的模型')
                        : t(
                            'Use the agent default or enter a model ID above.',
                            '请使用智能体默认模型或在上方输入模型 ID。'
                          )}
                    </small>
                  )}
                </>
              )}
            </div>
            {!tool && (
              <div className="comboboxFooter">
                <button
                  type="button"
                  className="sm ghost comboboxFooterBtn"
                  onClick={() => {
                    navigate(null)
                    go('engines', 'providers')
                  }}
                >
                  <Settings2 />
                  {t('Manage agents & models', '管理智能体与模型')}
                </button>
              </div>
            )}
          </div>,
          document.body
        )}
    </>
  )
}
