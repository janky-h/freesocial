import { VideoProviders } from './VideoProvider'
import { useBrowserStatus, browserGuidance, browserLabel } from './browser'
import type { Profile } from '../../shared/types'
import { ConfirmDialog } from './ConfirmDialog'
import { Drawer } from './Drawer'
import { useState, useEffect } from 'react'
import type { Output } from '../../shared/api'
import {
  Check,
  CircleCheck,
  ChevronRight,
  Copy,
  Search,
  RefreshCw,
  Trash2,
  Pencil,
  Terminal,
  Film,
  Layers,
  Link2,
  ShieldCheck,
  Unlink
} from 'lucide-react'
import { providers, tools, download } from '../../shared/catalog'
import { agentFor, canUseAgent } from '../../shared/agents'
import {
  state,
  brand,
  call,
  run,
  runBackground,
  t,
  refresh,
  notify,
  set,
  go,
  scanAgents,
  errorMessage
} from './state'
import { DS, Tool, Model, ProfileName } from './Identity'
import { EngineCombobox, InstanceCombobox, ModelCombobox } from './Combobox'
function Url({ url }: { url: string }) {
  return (
    <div className="urlRow">
      <span title={url}>{url}</span>
      <button
        className="sm ghost"
        onClick={() =>
          run(async () => {
            await navigator.clipboard.writeText(url)
            notify(t('URL copied', '已复制网址'))
          })
        }
        type="button"
      >
        <Copy />
        {t('Copy', '复制')}
      </button>
    </div>
  )
}
export function EngineSettings() {
  const current = state((s) => s.engineTab)
  const tabs = [
    { key: 'local', name: t('Local agents', '本地智能体'), Icon: Terminal, Panel: LocalAgents },
    { key: 'providers', name: t('LLM providers', '模型提供商'), Icon: Layers, Panel: Providers },
    { key: 'video', name: t('Video models', '视频模型'), Icon: Film, Panel: VideoProviders }
  ] as const
  return (
    <>
      <div className="engineTabsWrap">
        <div
          className="segmented"
          role="tablist"
          aria-label={t('Agents & models', '智能体与模型')}
          aria-orientation="horizontal"
        >
          {tabs.map(({ key, name, Icon }, i) => (
            <button
              type="button"
              key={key}
              id={'engine-tab-' + key}
              role="tab"
              aria-controls={'engine-panel-' + key}
              aria-selected={current === key}
              tabIndex={current === key ? 0 : -1}
              onClick={() => set({ engineTab: key })}
              onKeyDown={(e) => {
                if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return
                e.preventDefault()
                const next =
                  tabs[
                    e.key === 'Home'
                      ? 0
                      : e.key === 'End'
                        ? tabs.length - 1
                        : (i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length
                  ].key
                set({ engineTab: next })
                document.getElementById('engine-tab-' + next)?.focus()
              }}
            >
              <Icon />
              {name}
            </button>
          ))}
        </div>
      </div>
      {tabs.map(({ key, Panel }) => (
        <div
          className="enginePanel"
          key={key}
          id={'engine-panel-' + key}
          role="tabpanel"
          aria-labelledby={'engine-tab-' + key}
          hidden={key !== current}
        >
          <Panel />
        </div>
      ))}
    </>
  )
}
function AgentAccess({ id }: { id: string }) {
  const [access, show] = useState<Output<'agent.access'>>()
  const [key, editKey] = useState('')
  const [failed, fail] = useState(false)
  const [confirmRemoveKey, setConfirmRemoveKey] = useState(false)
  const workspace = brand()
  useEffect(() => {
    let active = true
    call('agent.access', { brand: workspace, engine: id })
      .then((result) => {
        if (active) show(result)
      })
      .catch(() => {
        if (active) fail(true)
      })
    return () => {
      active = false
    }
  }, [workspace, id])
  if (!access)
    return (
      <small>
        {failed
          ? t('Unable to check this installation. Scan again.', '无法检查此安装，请重新扫描。')
          : t('Checking command…', '正在检查命令…')}
      </small>
    )
  const change = (value: string | null) =>
    run(async () => {
      const result = await call('agent.key', {
        brand: workspace,
        engine: id,
        revision: access.revision,
        key: value
      })
      editKey('')
      show(await call('agent.access', { brand: workspace, engine: id }))
      if (result.cleanupPending)
        return notify(
          t('The old encrypted key file could not be removed.', '未能删除旧的加密密钥文件。'),
          true
        )
      notify(
        value ? t('Agent key saved', '智能体密钥已保存') : t('Agent key removed', '已删除智能体密钥')
      )
    })
  return (
    <>
      <h3>{t('Agent credentials', '智能体凭据')}</h3>
      <small>
        {t(
          'This key is encrypted locally and used only for this installation in this workspace. Changing it requires new approval for scheduled jobs.',
          '密钥在本机加密，仅用于本工作区的此安装。更改密钥后，定时任务需要重新确认。'
        )}
      </small>
      {access.changed && (
        <small role="alert">
          {t(
            'The installation changed. Replace or remove the saved key before using this agent.',
            '安装已变更。请先更换或删除已保存的密钥。'
          )}
        </small>
      )}
      <label>
        {access.credential}
        <input
          type="password"
          autoComplete="new-password"
          maxLength={4096}
          value={key}
          onChange={(e) => editKey(e.target.value)}
          placeholder={
            access.saved
              ? t('Saved · enter a replacement', '已保存 · 输入新密钥')
              : t('Optional key for this agent', '此智能体的专用密钥（可选）')
          }
        />
      </label>
      <div className="row">
        <button type="button" disabled={!key.trim()} onClick={() => change(key)}>
          {access.saved ? t('Replace key', '更换密钥') : t('Save key', '保存密钥')}
        </button>
        {access.saved && (
          <button type="button" onClick={() => setConfirmRemoveKey(true)}>
            {t('Remove key', '删除密钥')}
          </button>
        )}
      </div>
      {confirmRemoveKey && (
        <ConfirmDialog
          tone="danger"
          tool={id}
          title={t('Remove this agent key?', '删除此智能体密钥？')}
          message={t(
            'This removes the locally encrypted key for this agent in the active workspace. Scheduled jobs using this agent will require fresh approval.',
            '此操作将删除当前工作区中为该智能体本地加密保存的密钥，已计划任务需重新确认。'
          )}
          confirmLabel={t('Remove key', '删除密钥')}
          close={() => setConfirmRemoveKey(false)}
          onConfirm={async () => {
            await change(null)
            setConfirmRemoveKey(false)
          }}
        />
      )}
    </>
  )
}
function AgentService({ id }: { id: string }) {
  const saved = state((s) => s.data!.agentServices[id])
  const [port, changePort] = useState(saved?.port.toString() ?? '')
  const [model, changeModel] = useState(saved?.model ?? '')
  const [confirmRemoveService, setConfirmRemoveService] = useState(false)
  function save(remove = false) {
    return run(async () => {
      await call('agent.service', {
        brand: brand(),
        engine: id,
        revision: saved?.revision ?? null,
        connection: remove ? null : { port: Number(port), model }
      })
      await refresh()
      notify(
        remove
          ? t('Service removed', '已移除本机服务')
          : t('Connection settings saved', '已保存连接设置')
      )
    })
  }
  return (
    <form
      className="form agentService"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <h3>{t('Local agent service', '本地智能体服务')}</h3>
      <small>
        {t(
          'Use the selected agent’s own text-only Chat Completions service on this computer. Disable its browser and command tools. No keys are sent.',
          '请使用所选智能体在本机提供的纯文本 Chat Completions 服务，并禁用其浏览器和命令工具。不会向该服务发送密钥。'
        )}
      </small>
      <label>
        {t('Port', '端口')}
        <input
          required
          type="number"
          min={1024}
          max={65535}
          value={port}
          onChange={(e) => changePort(e.target.value)}
        />
      </label>
      <code>http://127.0.0.1:{port || '…'}/v1/chat/completions</code>
      <label>
        {t('Agent ID on this service', '服务中的智能体标识')}
        <input required maxLength={160} value={model} onChange={(e) => changeModel(e.target.value)} />
      </label>
      <div className="row">
        <button
          type="submit"
          disabled={
            !model.trim() || !port || (saved?.port === Number(port) && saved?.model === model.trim())
          }
        >
          {t('Save connection', '保存连接')}
        </button>
        {saved && (
          <button type="button" onClick={() => setConfirmRemoveService(true)}>
            {t('Remove connection', '移除连接')}
          </button>
        )}
      </div>
      {confirmRemoveService && saved && (
        <ConfirmDialog
          tone="danger"
          tool={id}
          title={t('Remove local service connection?', '移除本机服务连接？')}
          message={t(
            'FreeSocial will stop sending requests to this local Chat Completions endpoint.',
            '移除后，FreeSocial 将不再向此本机 Chat Completions 端点发送请求。'
          )}
          details={[
            {
              label: t('Endpoint', '服务地址'),
              value: `http://127.0.0.1:${saved.port}/v1/chat/completions`,
              mono: true
            },
            {
              label: t('Agent ID', '智能体标识'),
              value: saved.model
            }
          ]}
          confirmLabel={t('Remove connection', '移除连接')}
          close={() => setConfirmRemoveService(false)}
          onConfirm={async () => {
            await save(true)
            setConfirmRemoveService(false)
          }}
        />
      )}
    </form>
  )
}
function BoundEngineName({ id }: { id: string }) {
  const profile = state((s) => s.data?.profiles.find((p) => p.id === id))
  const tool = agentFor(id)
  if (tool) return <Tool item={tool} />
  if (profile) return <ProfileName p={profile} />
  return <small>{t('Engine unavailable', '引擎不可用')}</small>
}

export function AutomationBindingPanel({ compact = false }: { compact?: boolean }) {
  const { data, agentResults, agentScan } = state()
  const browser = useBrowserStatus()
  const binding = data?.automationBinding ?? null
  const [selectedEngine, setSelectedEngine] = useState(binding?.engine || '')
  const [selectedInstance, setSelectedInstance] = useState(
    binding?.instance || (browser?.instances.length === 1 ? browser.instances[0].id : '')
  )

  useEffect(() => {
    if (binding) {
      setSelectedEngine(binding.engine)
      setSelectedInstance(binding.instance)
    } else if (!selectedInstance && browser?.instances.length === 1) {
      setSelectedInstance(browser.instances[0].id)
    }
  }, [binding?.engine, binding?.instance, browser?.instances.length])

  if (!data) return null
  const engineReady =
    data.profiles.some((p) => p.id === selectedEngine) ||
    canUseAgent(
      selectedEngine,
      agentResults,
      agentScan === 'ready',
      !!data.agentServices[selectedEngine]
    )
  const instances = browser?.instances ?? []
  const boundInstance = instances.find((x) => x.id === (binding?.instance || selectedInstance))
  const dirty = !binding || binding.engine !== selectedEngine || binding.instance !== selectedInstance

  async function saveBinding() {
    if (!selectedEngine || !selectedInstance) return
    await run(async () => {
      await call('automation.bind', {
        brand: brand(),
        engine: selectedEngine,
        instance: selectedInstance
      })
      set({ profile: selectedEngine })
      await refresh()
      notify(t('Local agent bound to DSphere Browser', '本地智能体已绑定到 DSphere 浏览器'))
    })
  }

  async function unbind() {
    await run(async () => {
      await call('automation.bind', { brand: brand(), engine: null, instance: null })
      setSelectedEngine('')
      await refresh()
      notify(t('Agent binding removed', '已解除智能体绑定'))
    })
  }

  async function testBinding() {
    await run(async () => {
      const res = await call('automation.test', { brand: brand() })
      await refresh()
      notify(t('Verified: ', '验证通过：') + res.engine + ' ⇄ ' + res.instanceName)
    })
  }

  async function syncWithDSphere() {
    await runBackground(async () => {
      const res = await call('automation.sync', { brand: brand() })
      await refresh()
      notify(
        t(
          `DSphere sync complete · ${res.verifiedAccounts} account(s) checked, ${res.refreshedWatches} monitor(s) refreshed`,
          `DSphere 数据同步完成 · 核验 ${res.verifiedAccounts} 个账号，刷新 ${res.refreshedWatches} 个监测项`
        )
      )
    })
  }

  if (compact) {
    return (
      <div className="card bindingCard">
        <div className="row">
          <Link2 />
          <h3>{t('Local Agent ↔ DSphere Browser Binding', '本地智能体 ↔ DSphere 浏览器绑定')}</h3>
          <span className="push" />
          {binding ? (
            <span
              className={
                'pill ' +
                (binding.status === 'verified' ? 'ok' : binding.status === 'error' ? 'warn' : 'muted')
              }
            >
              <span
                className={
                  'dot ' +
                  (binding.status === 'verified' ? 'online' : binding.status === 'error' ? 'warn' : '')
                }
              />
              {binding.status === 'verified'
                ? t('Verified', '已验证')
                : binding.status === 'error'
                  ? t('Needs check', '需检查')
                  : t('Bound', '已绑定')}
            </span>
          ) : (
            <span className="pill warn">
              <span className="dot warn" />
              {t('Not bound', '未绑定')}
            </span>
          )}
        </div>
        {binding ? (
          <>
            <div className="row bindingBridge">
              <BoundEngineName id={binding.engine} />
              <span>⇄</span>
              <DS />
              <b>{boundInstance?.name || binding.instance}</b>
              {binding.verifiedAt && (
                <small className="push">
                  {t('Verified ', '上次验证 ')}
                  {new Date(binding.verifiedAt).toLocaleString(data.locale)}
                </small>
              )}
            </div>
            <div className="row">
              <button className="primary sm" onClick={syncWithDSphere}>
                <RefreshCw />
                {t('Sync with DSphere', '与 DSphere 同步数据')}
              </button>
              <button className="sm" onClick={testBinding}>
                <ShieldCheck />
                {t('Test binding', '测试绑定')}
              </button>
              <button className="sm ghost" onClick={() => go('browser')}>
                {t('Configure binding', '修改绑定')}
              </button>
            </div>
          </>
        ) : (
          <div className="row">
            <small className="push">
              {t(
                'Bind a local agent or model to DSphere Browser to automate publishing, monitoring and data sync.',
                '绑定本地智能体或模型到 DSphere 浏览器，即可自动执行发布、监测与数据同步。'
              )}
            </small>
            <button className="primary sm" onClick={() => go('browser')}>
              <Link2 />
              {t('Bind Local Agent', '绑定本地智能体')}
            </button>
          </div>
        )}
      </div>
    )
  }

  return (
    <section className="browserSummary bindingPanel">
      <div className="row">
        <Link2 />
        <div>
          <h2>{t('Local Agent Binding', '本地智能体绑定')}</h2>
          <small>
            {t(
              'Bind one local agent or model to this DSphere Browser instance to drive publishing, monitoring and data sync.',
              '将本地智能体或模型绑定到 DSphere 浏览器实例，用于驱动自动化发布、监测与数据同步。'
            )}
          </small>
        </div>
        <span className="push" />
        {binding ? (
          <span
            className={
              'pill ' +
              (binding.status === 'verified' ? 'ok' : binding.status === 'error' ? 'warn' : 'muted')
            }
          >
            <span
              className={
                'dot ' +
                (binding.status === 'verified' ? 'online' : binding.status === 'error' ? 'warn' : '')
              }
            />
            {binding.status === 'verified'
              ? t('Verified', '已验证')
              : binding.status === 'error'
                ? t('Needs check', '需检查')
                : t('Bound · untested', '已绑定 · 未测试')}
          </span>
        ) : (
          <span className="pill warn">
            <span className="dot warn" />
            {t('Not bound', '未绑定')}
          </span>
        )}
      </div>

      {binding && (
        <div className="row bindingBridge">
          <BoundEngineName id={binding.engine} />
          <span>⇄</span>
          <DS />
          <b>{boundInstance?.name || binding.instance}</b>
          {binding.verifiedAt && (
            <small className="push">
              {t('Verified · ', '验证时间 · ')}
              {new Date(binding.verifiedAt).toLocaleString(data.locale)}
            </small>
          )}
        </div>
      )}

      <div className="pair">
        <div className="form">
          <h3>{t('1 · Local agent or model', '1 · 本地智能体或模型')}</h3>
          <EngineCombobox
            value={selectedEngine}
            onChange={setSelectedEngine}
            ariaLabel={t('Choose local agent or model', '选择本地智能体或模型')}
          />
          <div className="row" style={{ flexWrap: 'wrap' }}>
            <button
              type="button"
              className="sm ghost"
              disabled={agentScan === 'scanning'}
              onClick={scanAgents}
            >
              <RefreshCw />
              {agentScan === 'scanning'
                ? t('Scanning…', '扫描中…')
                : t('Scan local agents', '扫描本地智能体')}
            </button>
            <button type="button" className="sm ghost" onClick={() => go('engines', 'local')}>
              {t('Agents & models', '智能体与模型')}
            </button>
          </div>
        </div>

        <div className="form">
          <h3>{t('2 · DSphere Browser instance', '2 · DSphere 浏览器实例')}</h3>
          <InstanceCombobox
            instances={instances}
            value={selectedInstance}
            onChange={setSelectedInstance}
            ariaLabel={t('Choose DSphere Browser instance', '选择 DSphere 浏览器实例')}
          />
          {!instances.length && (
            <small className="alert">
              {browserGuidance(browser)
                ? t(
                    'You can select an instance once DSphere Browser connects.',
                    'DSphere 浏览器连接后即可选择实例。'
                  )
                : t(
                    'No online DSphere Browser instance detected. Open DSphere Browser above to select an instance.',
                    '未检测到在线的 DSphere 浏览器实例，请先在上方启动 DSphere 浏览器。'
                  )}
            </small>
          )}
        </div>
      </div>

      <div className="bindingActions">
        <button
          type="button"
          className="primary"
          disabled={!selectedEngine || !selectedInstance || !engineReady || !dirty}
          onClick={saveBinding}
        >
          <Check />
          {t('Save binding', '保存绑定')}
        </button>
        {binding && (
          <>
            <button type="button" onClick={testBinding}>
              <ShieldCheck />
              {t('Test binding', '测试绑定')}
            </button>
            <button type="button" onClick={syncWithDSphere}>
              <RefreshCw />
              {t('Sync with DSphere', '同步数据')}
            </button>
            <button type="button" className="ghost" onClick={unbind}>
              <Unlink />
              {t('Unbind', '解除绑定')}
            </button>
          </>
        )}
      </div>
    </section>
  )
}

function LocalAgents() {
  const { data, agentResults, agentScan } = state()
  const [query, search] = useState(''),
    [id, choose] = useState<string>()
  const scanning = agentScan === 'scanning'
  const current = agentScan === 'ready'
  const records = new Map(agentResults?.map((item) => [item.id, item]))
  const matches = (a: (typeof tools)[number], text: string) =>
    (a.name + ' ' + a.id).toLowerCase().includes(text.trim().toLowerCase())
  const entries = tools
    .filter((a) => matches(a, query))
    .map((tool) => ({ tool, record: records.get(tool.id) }))
    .sort((a, b) => Number(!!b.record?.detected) - Number(!!a.record?.detected))
  const selected = entries.find((a) => a.tool.id === id)?.tool
  const details = selected && records.get(selected.id)
  const service = selected && data!.agentServices[selected.id]
  const close = () => choose(undefined)
  const checkedAt = agentResults?.[0]?.checkedAt
  const time = (timestamp: number) => new Date(timestamp).toLocaleString(data!.locale)
  const status =
    agentScan === 'failed'
      ? t('Scan failed. Try again.', '扫描失败，请重试。')
      : scanning
        ? t('Checking local installations…', '正在检测本机安装情况…')
        : t('Detected agents appear first.', '已检测到的智能体排在前面。')
  return (
    <section className="view">
      <div className="viewInner">
        <div className="heading">
          <div>
            <h1>{t('Local agents', '本地智能体')}</h1>
            <small role="status">
              {status}
              {checkedAt && (
                <>
                  {' '}
                  · {current ? t('Last scan', '上次扫描') : t('Saved results', '已保存的结果')}{' '}
                  {time(checkedAt)}
                </>
              )}
            </small>
          </div>
          <button onClick={() => go('browser')}>
            <DS />
            {data!.automationBinding
              ? t('DSphere binding: Active', 'DSphere 绑定：已配置')
              : t('Bind to DSphere Browser', '绑定到 DSphere 浏览器')}
          </button>
          <button className="primary" disabled={scanning} onClick={scanAgents}>
            <RefreshCw />
            {scanning ? t('Scanning…', '扫描中…') : t('Scan again', '重新扫描')}
          </button>
        </div>
        <div className="agentsDirectory">
          <div className="row agentFilter">
            <label className="search">
              <Search />
              <input
                value={query}
                onChange={(e) => search(e.target.value)}
                placeholder={t('Search agents', '搜索智能体')}
              />
            </label>
            {current && (
              <small>
                {t('Detected', '已检测到')} · {entries.filter((x) => x.record?.detected).length} /{' '}
                {entries.length}
              </small>
            )}
          </div>
          <div className="scrollList tall agentList">
            {!entries.length && <small>{t('No matching agents', '没有匹配的智能体')}</small>}
            {entries.map(({ tool: a, record }) => (
              <button
                key={a.id}
                className={record?.detected ? 'detected' : undefined}
                aria-haspopup="dialog"
                aria-expanded={a === selected}
                onClick={() => choose(a.id)}
              >
                <Tool item={a} />
                {data!.automationBinding?.engine === a.id && (
                  <span className="pill ok">{t('Bound to DSphere', '已绑定 DSphere')}</span>
                )}
                {record?.detected && current && (
                  <small className="agentMode">
                    {record.direct || data!.agentServices[a.id]
                      ? t('Direct', '直接调用')
                      : t('Setup needed', '需要配置')}
                  </small>
                )}
                {record?.detected ? (
                  <small className="agentStatus">
                    <CircleCheck aria-hidden />
                    <span>
                      {current ? t('Detected', '已检测到') : t('Previously detected', '上次检测到')}
                      {record.version && ' · ' + record.version}
                    </span>
                  </small>
                ) : (
                  <small>
                    {record
                      ? t('Not detected', '未检测到')
                      : scanning
                        ? t('Checking…', '检测中…')
                        : t('Unchecked', '未检测')}
                  </small>
                )}
                <ChevronRight aria-hidden />
              </button>
            ))}
          </div>
        </div>
        {selected && (
          <Drawer title={t('Agent details', '智能体详情')} close={close} focus=".drawerTitle button">
            <section className="form">
              <h2>
                <Tool item={selected} />
              </h2>
              {details?.lastSeen && (!current || !details.detected) && (
                <small>
                  {t('Last seen', '上次检测到')} · {time(details.lastSeen)}
                </small>
              )}
              <small>
                {details?.lastSeen && (!current || !details.detected)
                  ? t('Last known version', '上次检测到的版本')
                  : t('Version', '版本')}{' '}
                · {details?.version || t('Unknown', '未知')}
              </small>
              {details?.locations.map((l) => (
                <code key={l}>{l}</code>
              ))}
              <h3>{t('Official installation guide', '官方安装指南')}</h3>
              <Url url={selected.officialUrl} />
              <p>{selected.guide[data!.locale]}</p>
              <h3>{t('Use in FreeSocial', '在 FreeSocial 中使用')}</h3>
              <p>
                {t(
                  'Choose this agent for writing, publishing, trend monitoring or post monitoring. Browser steps run through DSphere.',
                  '可在写作、发布、趋势监测和已发布内容监测时选择此智能体。浏览器操作由 DSphere 执行。'
                )}
              </p>
              {details?.detected && current && (
                <>
                  <small>
                    {service
                      ? t(
                          'FreeSocial sends requests directly to the configured local agent service.',
                          'FreeSocial 直接调用已配置的本地智能体服务。'
                        )
                      : details.direct
                        ? t(
                            'FreeSocial sends requests directly to this agent and reads its replies automatically. The agent must be signed in or have its required API key.',
                            'FreeSocial 直接调用此智能体并自动读取回复。请确保智能体已登录或已配置所需的 API 密钥。'
                          )
                        : t(
                            'This installation needs a compatible local service for direct use.',
                            '此安装需先配置兼容的本机服务才能直接调用。'
                          )}
                  </small>
                  {selected.id === 'claude-agent-teams' && (
                    <small>
                      {t(
                        'Uses the shared CLI in coordinator-only mode. No teammates are launched.',
                        '使用共享命令行工具，仅运行协调者，不启动其他成员。'
                      )}
                    </small>
                  )}
                  {selected.id === 'dsh' && (
                    <small>
                      {details.direct
                        ? t(
                            'Requires a compatible headless version and DEEPSEEK_API_KEY.',
                            '需要兼容的无界面版本和 DEEPSEEK_API_KEY。'
                          )
                        : t(
                            'The launcher or its dependencies could not be verified. Repair the installation and scan again before direct use.',
                            '无法验证启动器或其依赖。请修复安装后重新扫描，再使用直接调用。'
                          )}
                    </small>
                  )}
                  {selected.id === 'cursor' && details.direct && (
                    <small>
                      {t(
                        'Uses the agent executable with CURSOR_API_KEY in an isolated directory.',
                        '通过 CURSOR_API_KEY 在隔离目录中使用智能体命令行程序。'
                      )}
                    </small>
                  )}
                  {selected.id === 'claude' && (
                    <small>
                      {t(
                        'Use the existing CLI sign-in or a dedicated API key.',
                        '使用已登录的命令行工具或专用 API 密钥。'
                      )}
                    </small>
                  )}
                  {details.direct && !service ? (
                    <AgentAccess id={selected.id} key={selected.id} />
                  ) : (
                    <AgentService id={selected.id} key={service?.revision || selected.id} />
                  )}
                  <QuickBindToDSphere
                    agentId={selected.id}
                    ready={!!details.direct || !!service}
                    done={close}
                  />
                  <button
                    disabled={!details.direct && !service}
                    onClick={() => {
                      set({ profile: selected.id })
                      close()
                      go('queue')
                    }}
                  >
                    {t('Use in Publish Queue', '用于发布队列')}
                  </button>
                </>
              )}
              <small>
                {t(
                  'After installation, scan again. Discovery alone grants no execution or browser permissions.',
                  '安装完成后请重新扫描。检测到工具不会授予执行或浏览器权限。'
                )}
              </small>
            </section>
          </Drawer>
        )}
      </div>
    </section>
  )
}
const region = (key: string) =>
  ({
    beijing: t('Beijing', '北京'),
    singapore: t('Singapore', '新加坡'),
    cn: t('Mainland China', '中国大陆'),
    intl: t('International', '国际版'),
    default: t('Standard', '标准服务')
  })[key] || key
function Providers() {
  const { data, profile } = state()
  const [open, show] = useState(false)
  const [editing, edit] = useState<Profile>()
  function configure(provider: string, original?: Profile) {
    const catalog = providers.find((x) => x.id === provider)
    const position =
      original && catalog ? catalog.profiles.findIndex((x) => x.region === original.region) : 0
    if (position < 0 || (!catalog && provider !== 'custom')) {
      notify(
        t(
          'The saved provider or region is unavailable in this directory.',
          '当前目录中找不到已保存的提供商或区域。'
        ),
        true
      )
      return
    }
    edit(original)
    switchProfile(provider, position)
    api((original?.protocol as typeof protocol) || 'chat-completions')
    if (original) {
      type(original.model)
      if (!catalog) endpoint(original.baseUrl)
      else if (catalog.profiles[position].baseUrl.includes('{WorkspaceId}'))
        change(new URL(original.baseUrl).hostname.split('.')[0])
    }
    show(true)
  }
  function close() {
    password('')
    edit(undefined)
    show(false)
  }
  const [id, choose] = useState('openai'),
    [query, search] = useState(''),
    [area, select] = useState(0),
    [customUrl, endpoint] = useState(''),
    [model, type] = useState(''),
    [key, password] = useState(''),
    [workspace, change] = useState(''),
    [protocol, api] = useState<'messages' | 'responses' | 'chat-completions'>('chat-completions'),
    [testing, setTesting] = useState(false),
    [deletingProfile, setDeletingProfile] = useState<Profile | null>(null),
    [testResult, setTestResult] = useState<
      { ok: true; host: string; latencyMs: number } | { ok: false; message: string } | null
    >(null)
  const p = providers.find((x) => x.id === id),
    r = p?.profiles[area]
  const baseUrl = r ? r.baseUrl.replace('{WorkspaceId}', workspace || '{WorkspaceId}') : customUrl
  const local = !p && baseUrl.startsWith('http://127.0.0.1:')
  const selectedProtocol = (p?.protocol as typeof protocol) || protocol
  const selectedRegion = r?.region || editing?.region || 'custom'
  const destinationChanged =
    !!editing &&
    (editing.baseUrl !== baseUrl.trim().replace(/\/+$/, '') ||
      editing.region !== selectedRegion ||
      editing.protocol !== selectedProtocol)
  const keepKey = !!editing && !destinationChanged && !local
  const changed = !editing || destinationChanged || model.trim() !== editing.model || !!key.trim()
  const canTest =
    !testing &&
    !!model.trim() &&
    !baseUrl.includes('{WorkspaceId}') &&
    (local || keepKey || !!key.trim())
  useEffect(() => {
    setTestResult(null)
  }, [open, id, area, workspace, customUrl, protocol, model, key])
  const entries = providers.filter((a) =>
    [
      a.id,
      a.name.en,
      a.name['zh-CN'],
      ...a.profiles.flatMap((x) => [x.baseUrl, ...x.models.map((m) => m.id)])
    ]
      .join(' ')
      .toLowerCase()
      .includes(query.toLowerCase())
  )
  function switchProfile(id: string, i = 0) {
    choose(id)
    select(i)
    password('')
    change('')
    type('')
    endpoint('')
  }
  const testDraft = () => {
    if (!canTest) return
    setTesting(true)
    setTestResult(null)
    void (async () => {
      try {
        const res = await call('profile.testDraft', {
          brand: brand(),
          provider: id,
          region: selectedRegion,
          model: model.trim(),
          baseUrl,
          protocol: selectedProtocol,
          key,
          ...(editing ? { id: editing.id, revision: editing.revision } : {})
        })
        setTestResult({ ok: true, host: res.host, latencyMs: res.latencyMs })
        notify(
          t(
            `Connection verified · ${res.host} (${res.latencyMs}ms)`,
            `连接测试通过 · ${res.host}（${res.latencyMs}ms）`
          )
        )
      } catch (e) {
        const code = e instanceof Error ? e.message : 'unexpected'
        const message =
          code === 'canceled'
            ? t('Test request canceled.', '已取消测试请求。')
            : code === 'denied'
              ? t(
                  'API key was rejected (401/403). Check your key, region, and model access.',
                  'API 密钥无效或无权限（401/403），请检查密钥、服务区域和模型权限。'
                )
              : code === 'invalid'
                ? t(
                    'Check the base URL, model ID, and API key format.',
                    '请检查基础地址、模型标识和 API 密钥格式。'
                  )
                : code === 'stale'
                  ? t(
                      'The saved profile changed. Close and reopen this drawer before testing.',
                      '已保存的配置发生变更，请关闭并重新打开抽屉后再测试。'
                    )
                  : t(
                      'Connection failed or unexpected model response. Check endpoint, region, and model ID.',
                      '无法连接到端点或模型返回异常，请检查基础地址、服务区域和模型标识。'
                    )
        setTestResult({ ok: false, message })
      } finally {
        setTesting(false)
      }
    })()
  }
  const saveProfile = () =>
    run(async () => {
      if (!changed) return
      const values = {
        brand: brand(),
        provider: id,
        region: selectedRegion,
        model,
        baseUrl,
        protocol: selectedProtocol,
        key
      }
      let saved: { id: string; cleanupPending: boolean }
      try {
        saved = editing
          ? await call('profile.update', { ...values, id: editing.id, revision: editing.revision })
          : { id: await call('profile.save', values), cleanupPending: false }
      } catch (e) {
        if (editing && e instanceof Error && ['stale', 'forbidden'].includes(e.message)) {
          password('')
          await refresh()
          return notify(
            t(
              'The saved profile has changed. Close this drawer and reopen it to see the latest settings.',
              '配置已变更，请关闭抽屉后重新打开以查看最新设置。'
            ),
            true
          )
        }
        throw e
      }
      password('')
      await refresh()
      if (!editing) set({ profile: saved.id })
      close()
      if (saved.cleanupPending)
        return notify(
          t(
            'Profile saved. FreeSocial could not remove the old encrypted key file. The profile no longer uses it.',
            '配置已保存。旧密钥的加密文件未能删除，当前配置已不再使用它。'
          ),
          true
        )
      notify(t('Saved. Test the profile before using it.', '配置已保存。建议先测试连接。'))
    })
  return (
    <section className="view">
      <div className="viewInner">
        <div className="heading">
          <div>
            <h1>{t('LLM providers', '模型提供商')}</h1>
            <small>
              {t(
                'Offline directory · Check access for your region and plan.',
                '离线目录 · 可用性取决于区域和套餐。'
              )}
            </small>
          </div>
          <button onClick={() => configure('custom')}>{t('Custom endpoint', '自定义端点')}</button>
        </div>
        {data!.profiles.length > 0 && (
          <div className="listCard">
            {data!.profiles.map((a) => (
              <div className="listItem" key={a.id}>
                <ProfileName p={a} />
                <button
                  className="sm ghost"
                  aria-haspopup="dialog"
                  onClick={() => configure(a.provider, a)}
                >
                  <Pencil />
                  {t('Edit', '编辑')}
                </button>
                <button
                  className="sm"
                  onClick={() =>
                    run(async () => {
                      await call('profile.test', { brand: brand(), id: a.id })
                      notify(t('Connection verified', '连接测试成功'))
                    })
                  }
                >
                  {t('Test', '测试')}
                </button>
                <button
                  className="sm"
                  onClick={() => {
                    set({ profile: a.id })
                    go('queue')
                  }}
                >
                  {t('Use in Publish Queue', '用于发布队列')}
                </button>
                <button
                  className="sm ghost"
                  aria-label={t('Remove', '删除')}
                  onClick={() => setDeletingProfile(a)}
                >
                  <Trash2 />
                </button>
              </div>
            ))}
          </div>
        )}
        {deletingProfile && (
          <ConfirmDialog
            tone="danger"
            title={t('Remove saved profile and key?', '删除此模型配置及密钥？')}
            message={t(
              'This permanently deletes the saved model profile and its locally encrypted API key from this workspace.',
              '此操作将从当前工作区永久删除该模型配置及本地加密存储的 API 密钥，且无法撤销。'
            )}
            details={[
              {
                label: t('Model', '模型'),
                value: deletingProfile.model,
                model: deletingProfile.model,
                provider: deletingProfile.provider
              },
              {
                label: t('Endpoint', '服务地址'),
                value: new URL(deletingProfile.baseUrl).hostname,
                mono: true
              }
            ]}
            confirmLabel={t('Remove profile', '删除配置')}
            close={() => setDeletingProfile(null)}
            onConfirm={() =>
              run(async () => {
                const targetId = deletingProfile.id
                await call('profile.delete', { brand: brand(), id: targetId })
                if (profile === targetId) set({ profile: '' })
                setDeletingProfile(null)
                await refresh()
              })
            }
          />
        )}
        <div className="card">
          <label className="search">
            <Search />
            <input
              value={query}
              onChange={(e) => search(e.target.value)}
              placeholder={t('Find provider, model or host', '搜索提供商、模型或域名')}
            />
          </label>
          <div className="scrollList tall">
            {entries.map((x) => (
              <button key={x.id} onClick={() => configure(x.id)}>
                <Model provider={x.id} />
                <small>{x.profiles.length > 1 ? t('2 regions', '2 个区域') : x.protocol}</small>
                <span>{t('Configure…', '配置…')}</span>
              </button>
            ))}
          </div>
        </div>
        {open && (
          <Drawer
            title={
              editing ? t('Edit model profile', '编辑模型配置') : t('Add model profile', '添加模型配置')
            }
            close={close}
            focus={editing ? 'input[name=model]' : 'select'}
            actions={
              <>
                <button type="button" disabled={!canTest} onClick={testDraft}>
                  <ShieldCheck />
                  {testing ? t('Testing…', '测试中…') : t('Test connection', '测试连接')}
                </button>
                <button
                  className="primary"
                  type="submit"
                  form="modelForm"
                  disabled={!changed || !model.trim() || (!local && !keepKey && !key.trim())}
                >
                  <Check />
                  {editing ? t('Save changes', '保存更改') : t('Save profile', '保存配置')}
                </button>
              </>
            }
          >
            <form
              id="modelForm"
              className="form"
              onSubmit={(e) => {
                e.preventDefault()
                saveProfile()
              }}
            >
              <h2>
                <Model provider={id} />
              </h2>
              {p && r ? (
                <>
                  <label>
                    {t('Service region', '服务区域')}
                    <select
                      value={area}
                      onChange={(e) => {
                        const i = Number(e.target.value)
                        select(i)
                        password('')
                        if (!p.profiles[i].baseUrl.includes('{WorkspaceId}')) change('')
                      }}
                    >
                      {p.profiles.map((s, i) => (
                        <option key={i} value={i}>
                          {region(s.region)}
                        </option>
                      ))}
                    </select>
                  </label>
                  {r.baseUrl.includes('{WorkspaceId}') && (
                    <label>
                      {t('Workspace ID', '工作空间 ID')}
                      <input
                        required
                        pattern={'[a-z0-9\\-]+'}
                        value={workspace}
                        onChange={(e) => {
                          change(e.target.value)
                          password('')
                        }}
                      />
                    </label>
                  )}
                  <small>{p.protocol}</small>
                  <code>{baseUrl}</code>
                  <ModelCombobox provider={id} models={r.models} value={model} onChange={type} />
                </>
              ) : (
                <>
                  <label>
                    {t('API protocol', '接口协议')}
                    <select
                      value={protocol}
                      disabled={local}
                      onChange={(e) => {
                        api(e.target.value as typeof protocol)
                        password('')
                      }}
                    >
                      {['chat-completions', 'responses', 'messages'].map((k) => (
                        <option key={k}>{k}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    {t('HTTPS base URL or local server', 'HTTPS 基础地址或本机服务器')}
                    <input
                      required
                      type="url"
                      value={customUrl}
                      onChange={(e) => {
                        endpoint(e.target.value)
                        if (e.target.value.startsWith('http://127.0.0.1:')) api('chat-completions')
                        password('')
                      }}
                      placeholder="http://127.0.0.1:8080/v1"
                    />
                  </label>
                </>
              )}
              <label>
                {t('Model ID', '模型标识')}
                <div className="row">
                  {model && <Model provider={id} model={model} />}
                  <input
                    name="model"
                    required
                    maxLength={160}
                    value={model}
                    onChange={(e) => type(e.target.value)}
                  />
                </div>
              </label>
              {r && (
                <label>
                  {t('Get a key · Official portal', '申请密钥 · 官方入口')}
                  <Url url={r.apiKeyUrl} />
                </label>
              )}
              {editing && (destinationChanged || model.trim() !== editing.model) && (
                <small className="info">
                  {t(
                    'Review scheduled posts and monitors that use this profile. A different model or destination needs new approval.',
                    '请检查使用此配置的定时发布和监测项。更改模型或目标地址后需要重新授权。'
                  )}
                </small>
              )}
              {local ? (
                <small>
                  {t(
                    'Local Chat Completions at 127.0.0.1 · no key is sent.',
                    '本机 Chat Completions 服务 · 不发送密钥。'
                  )}
                </small>
              ) : (
                <>
                  <label>
                    {keepKey
                      ? t('Replace API key (optional)', '更换 API 密钥（可选）')
                      : t('API key', 'API 密钥')}
                    <input
                      type="password"
                      required={!keepKey}
                      placeholder={
                        keepKey
                          ? t('Leave blank to keep the saved key', '留空将保留已保存的密钥')
                          : t('Enter API key', '输入 API 密钥')
                      }
                      autoComplete="new-password"
                      value={key}
                      onChange={(e) => password(e.target.value)}
                    />
                  </label>
                  {destinationChanged && (
                    <small>
                      {t(
                        'Enter a key for the new destination. The previous key stays with its original settings until you save.',
                        '请为新地址输入密钥。保存前，原有配置及密钥保持不变。'
                      )}
                    </small>
                  )}
                  <small>
                    {t(
                      'Encrypted locally by the operating system. Test requests require confirmation.',
                      '由操作系统在本地加密。发送测试请求需确认。'
                    )}
                  </small>
                </>
              )}
              {testResult && (
                <div role="status" className={'profileTestStatus ' + (testResult.ok ? 'ok' : 'warn')}>
                  <span className={'dot ' + (testResult.ok ? 'online' : 'warn')} />
                  <span>
                    {testResult.ok
                      ? t(
                          `Connection verified · ${testResult.host} · ${testResult.latencyMs}ms`,
                          `连接测试通过 · ${testResult.host} · ${testResult.latencyMs}ms`
                        )
                      : testResult.message}
                  </span>
                </div>
              )}
            </form>
          </Drawer>
        )}
      </div>
    </section>
  )
}
export function Browser() {
  const browser = useBrowserStatus()
  const win = navigator.platform.startsWith('Win')
  const missing = browser?.installation === 'not-detected' || browser?.status === 'browser-not-installed'
  const online = !!browser?.instances.length
  const guidance = browserGuidance(browser)
  return (
    <section className="view">
      <div className="viewInner">
        <div className="heading">
          <div>
            <h1>
              <DS /> DSphere {t('Browser', '浏览器')}
            </h1>
            <small>
              {t(
                'FreeSocial automatically checks this computer for DSphere Browser.',
                'FreeSocial 自动检测本机的 DSphere 浏览器。'
              )}
            </small>
          </div>
        </div>
        <section className="browserSummary">
          <div className="row" role="status">
            <span aria-hidden className={'dot ' + (online ? 'online' : missing ? 'error' : 'warn')} />
            <h2>{browserLabel(browser)}</h2>
            {browser?.installation === 'detected' && (
              <small className="push">{t('Installed on this computer', '本机已安装')}</small>
            )}
          </div>
          {online && (
            <>
              <div className="listItem">
                <b>{t('Online instances', '在线实例')}</b>
                <span className="pill ok">{browser!.instances.length}</span>
              </div>
              {browser!.instances.map((instance) => (
                <div key={instance.id} className="row">
                  <DS />
                  <span>{instance.name}</span>
                </div>
              ))}
              <div className="row">
                <button className="sm" onClick={() => go('accounts')}>
                  {t('Manage accounts', '管理账号')}
                </button>
              </div>
            </>
          )}
          {missing && (
            <>
              <p>
                {t(
                  'FreeSocial couldn’t locate DSphere Browser on this computer. If it’s already installed, open it to connect.',
                  '本机未检测到 DSphere 浏览器。如果已安装，请打开浏览器以连接。'
                )}
              </p>
              <h3>
                {t('Installation guide', '安装指南')} · {win ? 'Windows' : 'macOS'}
              </h3>
              <Url url={download} />
              <ol>
                <li>
                  {t(
                    'Open the official download page and choose the installer for this computer.',
                    '打开官方下载页面，选择适用于本机的安装包。'
                  )}
                </li>
                <li>
                  {win
                    ? t(
                        'Run the Windows installer and open DSphere Browser from the Start menu.',
                        '运行 Windows 安装程序，从开始菜单打开 DSphere 浏览器。'
                      )
                    : t(
                        'Install the macOS package and open DSphere Browser from Applications.',
                        '安装 macOS 版本，从“应用程序”打开 DSphere 浏览器。'
                      )}
                </li>
                <li>
                  {t(
                    'Return to FreeSocial. This page updates automatically.',
                    '返回 FreeSocial，此页面会自动更新。'
                  )}
                </li>
              </ol>
            </>
          )}
          {browser?.status === 'browser-incompatible' && <p>{errorMessage('browser-incompatible')}</p>}
          {guidance && <p>{guidance}</p>}
          {browser && browser.status !== 'browser-incompatible' && !guidance && !missing && !online && (
            <>
              <p>
                {browser.installation === 'detected'
                  ? t(
                      'DSphere Browser is installed. Open it under your current user account and keep it running. FreeSocial will connect automatically.',
                      '本机已安装 DSphere 浏览器。请在当前用户下打开并保持运行，FreeSocial 将自动连接。'
                    )
                  : t(
                      'FreeSocial couldn’t verify the browser status. Open DSphere Browser if it’s installed. Detection will retry automatically.',
                      '暂时无法确认浏览器状态。如已安装，请打开 DSphere 浏览器。系统将自动重试。'
                    )}
              </p>
              {browser.installation === 'detected' && (
                <div className="row">
                  <button
                    className="primary"
                    onClick={() =>
                      run(async () => {
                        const next = await call('browser.launch', {})
                        set({ browser: next })
                        notify(
                          next.instances.length
                            ? t('DSphere Browser connected', 'DSphere 浏览器已连接')
                            : browserGuidance(next) ||
                                t(
                                  'Launch requested · waiting for DSphere Browser',
                                  '已请求启动 · 等待 DSphere 浏览器连接'
                                )
                        )
                      })
                    }
                  >
                    {t('Launch DSphere Browser', '启动 DSphere 浏览器')}
                  </button>
                </div>
              )}
            </>
          )}
        </section>
        <AutomationBindingPanel />
      </div>
    </section>
  )
}

function QuickBindToDSphere({
  agentId,
  ready,
  done
}: {
  agentId: string
  ready: boolean
  done: () => void
}) {
  const browser = useBrowserStatus()
  const binding = state((s) => s.data?.automationBinding)
  const instances = browser?.instances ?? []
  const [inst, setInst] = useState(binding?.instance || (instances.length === 1 ? instances[0].id : ''))
  useEffect(() => {
    if (!inst && instances.length === 1) setInst(instances[0].id)
  }, [instances.length])
  const isBoundHere = binding?.engine === agentId && binding?.instance === inst
  return (
    <div className="formSection">
      <h3>
        <DS /> {t('Bind to DSphere Browser', '绑定到 DSphere 浏览器')}
      </h3>
      <small>
        {t(
          'Bind this local agent as the workspace automation engine for DSphere Browser publishing, monitoring and data sync.',
          '将此本地智能体设为当前工作区的 DSphere 浏览器自动化引擎，用于发布、监测和数据同步。'
        )}
      </small>
      {instances.length > 0 ? (
        <InstanceCombobox
          instances={instances}
          value={inst}
          onChange={setInst}
          ariaLabel={t('DSphere Browser instance', 'DSphere 浏览器实例')}
        />
      ) : (
        <small>
          {browserGuidance(browser) ||
            t(
              'Open DSphere Browser to select an online instance.',
              '请先打开 DSphere 浏览器以选择在线实例。'
            )}
        </small>
      )}
      <div className="row">
        <button
          type="button"
          className="primary"
          disabled={!ready || !inst || isBoundHere}
          onClick={() =>
            run(async () => {
              await call('automation.bind', {
                brand: brand(),
                engine: agentId,
                instance: inst
              })
              set({ profile: agentId })
              await refresh()
              notify(t('Bound local agent to DSphere Browser', '本地智能体已绑定到 DSphere 浏览器'))
              done()
            })
          }
        >
          <Link2 />
          {isBoundHere
            ? t('Bound to this instance', '已绑定此实例')
            : t('Bind to DSphere Browser', '绑定到 DSphere 浏览器')}
        </button>
      </div>
    </div>
  )
}
