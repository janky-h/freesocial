import { useEffect, useState } from 'react'
import { Check, Download, Pencil, Plus, Shield, Sparkles, Trash2 } from 'lucide-react'
import type { Output } from '../../shared/api'
import { Drawer } from './Drawer'
import { AccountName, DS } from './Identity'
import { AccountMultiCombobox, EngineCombobox } from './Combobox'
import { accountAutomated, Identity } from './Social'
import { useBrowserStatus } from './browser'
import { brand, call, notify, openQueueComposer, run, set, state, t } from './state'
import './operations.css'

type Campaign = Output<'campaign.list'>[number]
type Variant = Campaign['variants'][number]

export function Campaigns() {
  const { data, socialTick, profile, campaignPrefill } = state()
  const [list, setList] = useState<Campaign[]>([])
  const [selectedId, setSelectedId] = useState('')
  const [drawer, setDrawer] = useState<
    | null
    | { kind: 'create' }
    | { kind: 'edit-source' }
    | { kind: 'edit-variant'; accountId: string }
    | { kind: 'stage' }
  >(null)

  const [newTitle, setNewTitle] = useState('')
  const [newPillar, setNewPillar] = useState('Product Lab Test')
  const [newBrief, setNewBrief] = useState('')
  const [newSourceUrl, setNewSourceUrl] = useState('')
  const [selectedAccounts, setSelectedAccounts] = useState<string[]>([])

  const [sourceDraft, setSourceDraft] = useState({ title: '', pillar: '', brief: '' })
  const [variantDraft, setVariantDraft] = useState({
    title: '',
    body: '',
    mode: 'publish' as 'publish' | 'draft',
    engine: ''
  })
  const [staggerMinutes, setStaggerMinutes] = useState(15)
  const [stageAccounts, setStageAccounts] = useState<string[]>([])
  const browser = useBrowserStatus()
  const onlineInstances = (browser?.instances ?? []).map((i) => i.id)

  const accounts = data?.accounts ?? []
  const defaultEngine = profile || data?.automationBinding?.engine || ''

  async function reload(preferId?: string) {
    const active = brand()
    const rows = await call('campaign.list', { brand: active })
    if (brand() !== active) return
    setList(rows)
    const targetId =
      preferId ?? (rows.some((r) => r.id === selectedId) ? selectedId : (rows[0]?.id ?? ''))
    setSelectedId(targetId)
  }

  useEffect(() => {
    void reload().catch(() => {})
  }, [data?.active, socialTick])

  useEffect(() => {
    if (!campaignPrefill) return
    setNewTitle(campaignPrefill.title)
    setNewPillar(campaignPrefill.pillar || 'Product Lab Test')
    setNewBrief(campaignPrefill.brief)
    setNewSourceUrl(campaignPrefill.sourceUrl || '')
    setSelectedAccounts(accounts.slice(0, 4).map((a) => a.id))
    setDrawer({ kind: 'create' })
    set({ campaignPrefill: null })
  }, [campaignPrefill])

  const active = list.find((c) => c.id === selectedId) ?? null
  const editingVariant: Variant | undefined =
    drawer?.kind === 'edit-variant'
      ? active?.variants.find((v) => v.accountId === drawer.accountId)
      : undefined

  function openEditSource(c: Campaign) {
    setSourceDraft({ title: c.title, pillar: c.pillar, brief: c.sourceBrief })
    setDrawer({ kind: 'edit-source' })
  }

  function openEditVariant(v: Variant) {
    setVariantDraft({
      title: v.title,
      body: v.body,
      mode: v.mode,
      engine: v.engine || defaultEngine
    })
    setDrawer({ kind: 'edit-variant', accountId: v.accountId })
  }

  return (
    <div className="opsStack" style={{ gap: 14 }}>
      <div className="opsCardHead">
        <div>
          <h2>{t('Campaigns · 1-to-N Multi-Channel Matrix', '内容企划 · 一源多端矩阵')}</h2>
          <small>
            {t(
              'Adapt one source brief into native platform versions with Brand Playbook compliance pre-flight · Manual-only sites stay separated',
              '将一份主简报改写为各平台原生版本并执行品牌大脑合规预检 · 限制自动化的平台独立导出'
            )}
          </small>
        </div>
        <div className="row">
          {list.length > 0 && (
            <select
              aria-label={t('Select campaign', '选择企划')}
              value={selectedId}
              onChange={(e) => setSelectedId(e.target.value)}
            >
              {list.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title} (v{c.sourceRevision})
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            className="primary sm"
            onClick={() => {
              setNewTitle('')
              setNewBrief('')
              setNewSourceUrl('')
              setSelectedAccounts(accounts.slice(0, 4).map((a) => a.id))
              setDrawer({ kind: 'create' })
            }}
          >
            <Plus />
            {t('New campaign', '新建企划')}
          </button>
        </div>
      </div>

      {active ? (
        <div className="opsSideMain">
          <article className="opsCard">
            <div className="opsCardHead">
              <h3>
                {t('Master Source Brief', '主创意简报')}{' '}
                <span className="opsPill">v{active.sourceRevision}</span>
              </h3>
              <div className="row" style={{ gap: 4 }}>
                <button type="button" className="sm ghost" onClick={() => openEditSource(active)}>
                  <Pencil />
                  {t('Edit brief', '编辑简报')}
                </button>
                <button
                  type="button"
                  className="sm ghost"
                  aria-label={t('Delete campaign', '删除企划')}
                  onClick={() =>
                    run(async () => {
                      await call('campaign.delete', { brand: brand(), id: active.id })
                      await reload()
                      notify(t('Campaign deleted', '企划已删除'))
                    })
                  }
                >
                  <Trash2 />
                </button>
              </div>
            </div>
            <strong>{active.title}</strong>
            {active.pillar && <span className="opsPill info">{active.pillar}</span>}
            <p style={{ margin: 0, fontSize: 13, whiteSpace: 'pre-wrap' }}>
              {active.sourceBrief || t('No source brief written yet.', '尚未填写主创意简报。')}
            </p>
            <div className={'opsLintBar ' + (active.sourceCompliance.passed ? 'ok' : 'danger')}>
              <Shield />
              <span>
                {active.sourceCompliance.passed
                  ? t('Source passes Brand Playbook rules', '主简报已通过品牌大脑合规检查')
                  : active.sourceCompliance.issues[0]?.message}
              </span>
            </div>
            <button
              type="button"
              className="primary sm"
              disabled={
                !active.variants.some((v) => !v.manualOnly && v.compliance.passed && v.body.trim())
              }
              onClick={() => {
                setStageAccounts(
                  active.variants
                    .filter((v) => !v.manualOnly && v.compliance.passed && v.body.trim())
                    .map((v) => v.accountId)
                )
                setDrawer({ kind: 'stage' })
              }}
            >
              <DS />
              {t('Stage compliant channels for DSphere Browser', '送审合规渠道至 DSphere 浏览器')}
            </button>
          </article>

          <div className="opsGrid2">
            {active.variants.map((v) => {
              const acc = accounts.find((a) => a.id === v.accountId)
              return (
                <article key={v.id} className={'opsVariantCard' + (v.manualOnly ? ' manual' : '')}>
                  <div className="opsCardHead">
                    {acc ? <AccountName account={acc} /> : <b>{v.accountLabel}</b>}
                    <div className="row" style={{ gap: 6 }}>
                      {v.sourceStale && (
                        <span className="opsPill info">
                          {t(
                            `Source updated (v${v.sourceRevisionAtEdit}→v${active.sourceRevision})`,
                            '主简报已更新'
                          )}
                        </span>
                      )}
                      <span
                        className={
                          'opsPill ' + (v.manualOnly ? '' : v.compliance.passed ? 'ok' : 'danger')
                        }
                      >
                        {v.manualOnly
                          ? t('Manual export only', '仅手动导出')
                          : v.compliance.passed
                            ? t('Compliant', '合规就绪')
                            : t(`${v.compliance.blocking} block`, `${v.compliance.blocking} 阻断`)}
                      </span>
                    </div>
                  </div>

                  {v.title && <strong style={{ fontSize: 13 }}>{v.title}</strong>}
                  <p style={{ margin: 0, fontSize: 12.5, whiteSpace: 'pre-wrap' }}>
                    {v.body ||
                      t(
                        'Empty variant — click Edit to draft or adapt.',
                        '尚未撰写渠道文案，点击编辑或 AI 改写。'
                      )}
                  </p>

                  {v.compliance.issues.map((issue) => (
                    <div
                      key={issue.ruleId + issue.phrase}
                      className={'opsLintBar ' + (issue.severity === 'block' ? 'danger' : 'warn')}
                    >
                      <span>{issue.message}</span>
                      {issue.phrase && issue.replacement && (
                        <button
                          type="button"
                          className="sm"
                          onClick={() =>
                            run(async () => {
                              await call('campaign.saveVariant', {
                                brand: brand(),
                                campaignId: active.id,
                                accountId: v.accountId,
                                title: v.title.replaceAll(issue.phrase, issue.replacement),
                                body: v.body.replaceAll(issue.phrase, issue.replacement),
                                mode: v.mode,
                                engine: v.engine || defaultEngine
                              })
                              await reload(active.id)
                            })
                          }
                        >
                          {t(`Replace → "${issue.replacement}"`, `替换为「${issue.replacement}」`)}
                        </button>
                      )}
                    </div>
                  ))}

                  <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
                    {!v.manualOnly && (v.engine || defaultEngine) ? (
                      <div className="row" style={{ gap: 6 }}>
                        <Identity id={v.engine || defaultEngine} />
                        <span className="opsPill">
                          {v.mode === 'draft' ? t('Draft', '草稿') : t('Publish', '公开')}
                        </span>
                      </div>
                    ) : (
                      <small className="row" style={{ gap: 4 }}>
                        <DS />
                        {t('Excluded from DSphere Browser batch', '不参与 DSphere 浏览器批量提交')}
                      </small>
                    )}
                    <div className="row" style={{ gap: 6 }}>
                      <button type="button" className="sm" onClick={() => openEditVariant(v)}>
                        <Pencil />
                        {t('Edit', '编辑')}
                      </button>
                      {v.manualOnly && (
                        <button
                          type="button"
                          className="sm"
                          onClick={() =>
                            run(async () => {
                              const staged = await call('campaign.stageBatch', {
                                brand: brand(),
                                campaignId: active.id,
                                accountIds: [v.accountId],
                                baseScheduledAt: null,
                                staggerMinutes: 0
                              })
                              const row = staged.staged[0]
                              if (!row) return
                              const exported = await call('export.prepare', {
                                brand: brand(),
                                id: row.docId,
                                revision: row.revision
                              })
                              if (exported)
                                notify(
                                  t('Exported manual package · ', '已导出手动包 · ') + exported.name
                                )
                            })
                          }
                        >
                          <Download />
                          {t('Export', '导出')}
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              )
            })}
            {active.variants.length === 0 && (
              <article className="opsCard">
                <small>
                  {t(
                    'Add accounts in Accounts first to create per-channel adaptations.',
                    '请先在“账号管理”中添加账号，以生成各渠道适配版本。'
                  )}
                </small>
              </article>
            )}
          </div>
        </div>
      ) : (
        <article className="opsCard">
          <h3>{t('No campaigns yet', '尚未创建内容企划')}</h3>
          <small>
            {t(
              'Start a 1-to-N Campaign to turn one source brief into native versions for Douyin, Xiaohongshu, Weixin, TikTok and manual exports.',
              '创建一源多端企划，将一份主创意简报快速适配至抖音、小红书、微信公众号、TikTok 与手动导出渠道。'
            )}
          </small>
        </article>
      )}

      {/* Right-side Drawers for Create Campaign, Edit Source Brief, Edit Variant, Stage Matrix */}
      {drawer?.kind === 'create' && (
        <Drawer
          title={t('New 1-to-N Campaign', '新建一源多端企划')}
          size="wide"
          close={() => setDrawer(null)}
          actions={
            <button
              type="button"
              className="primary"
              disabled={!newTitle.trim()}
              onClick={() =>
                run(async () => {
                  const created = await call('campaign.create', {
                    brand: brand(),
                    title: newTitle.trim(),
                    pillar: newPillar.trim(),
                    sourceBrief: newBrief,
                    sourceUrl: newSourceUrl,
                    accountIds: selectedAccounts
                  })
                  setDrawer(null)
                  await reload(created.id)
                  notify(t('Campaign created', '企划已创建'))
                })
              }
            >
              <Check />
              {t('Create campaign', '创建企划')}
            </button>
          }
        >
          <div className="form">
            <label>
              {t('Campaign title', '企划标题')}
              <input
                value={newTitle}
                placeholder={t('e.g. Q1 Cold-Brew Bottle Launch', '如：Q1 便携冷萃瓶发布')}
                onChange={(e) => setNewTitle(e.target.value)}
              />
            </label>
            <label>
              {t('Content pillar', '内容栏目')}
              <input value={newPillar} onChange={(e) => setNewPillar(e.target.value)} />
            </label>
            <label>
              {t('Master source brief', '主创意简报')}
              <textarea
                rows={5}
                value={newBrief}
                placeholder={t(
                  'Core angle, verified proof points, key message…',
                  '输入核心角度、实测要点与关键信息…'
                )}
                onChange={(e) => setNewBrief(e.target.value)}
              />
            </label>
            <label>
              {t('Target accounts', '目标账号')}
              <AccountMultiCombobox
                accounts={accounts}
                values={selectedAccounts}
                onChange={setSelectedAccounts}
                onlineInstances={onlineInstances}
                isAutomated={accountAutomated}
                ariaLabel={t('Target accounts in this campaign', '参与本企划的目标账号')}
              />
            </label>
          </div>
        </Drawer>
      )}

      {drawer?.kind === 'edit-source' && active && (
        <Drawer
          title={t(
            `Edit source brief (v${active.sourceRevision})`,
            `编辑主创意简报 (v${active.sourceRevision})`
          )}
          size="wide"
          close={() => setDrawer(null)}
          actions={
            <button
              type="button"
              className="primary"
              disabled={!sourceDraft.title.trim()}
              onClick={() =>
                run(async () => {
                  const updated = await call('campaign.updateSource', {
                    brand: brand(),
                    id: active.id,
                    expectedRevision: active.sourceRevision,
                    title: sourceDraft.title.trim(),
                    pillar: sourceDraft.pillar.trim(),
                    sourceBrief: sourceDraft.brief
                  })
                  setDrawer(null)
                  await reload(updated.id)
                  notify(
                    t(
                      `Source updated to v${updated.sourceRevision}. Manual channel edits preserved.`,
                      `主简报已更新至 v${updated.sourceRevision}，人工修改过的渠道版本已保留。`
                    )
                  )
                })
              }
            >
              <Check />
              {t('Save source revision', '保存主简报新版本')}
            </button>
          }
        >
          <div className="form">
            <label>
              {t('Title', '标题')}
              <input
                value={sourceDraft.title}
                onChange={(e) => setSourceDraft({ ...sourceDraft, title: e.target.value })}
              />
            </label>
            <label>
              {t('Content pillar', '内容栏目')}
              <input
                value={sourceDraft.pillar}
                onChange={(e) => setSourceDraft({ ...sourceDraft, pillar: e.target.value })}
              />
            </label>
            <label>
              {t('Master source brief', '主文案与要点')}
              <textarea
                rows={7}
                value={sourceDraft.brief}
                onChange={(e) => setSourceDraft({ ...sourceDraft, brief: e.target.value })}
              />
            </label>
          </div>
        </Drawer>
      )}

      {drawer?.kind === 'edit-variant' && active && editingVariant && (
        <Drawer
          title={t('Edit channel variant', '编辑渠道适配版本')}
          size="wide"
          close={() => setDrawer(null)}
          actions={
            <>
              {variantDraft.engine && (
                <button
                  type="button"
                  onClick={() =>
                    run(async () => {
                      const adapted = await call('campaign.adapt', {
                        brand: brand(),
                        campaignId: active.id,
                        accountId: editingVariant.accountId,
                        engine: variantDraft.engine
                      })
                      setVariantDraft({
                        ...variantDraft,
                        title: adapted.title,
                        body: adapted.body
                      })
                      notify(
                        t(
                          'Native adaptation generated — review before saving',
                          '已生成原生适配文案，请核对后保存'
                        )
                      )
                    })
                  }
                >
                  <Sparkles />
                  {t('AI Adapt', 'AI 改写')}
                </button>
              )}
              <button
                type="button"
                className="primary"
                onClick={() =>
                  run(async () => {
                    await call('campaign.saveVariant', {
                      brand: brand(),
                      campaignId: active.id,
                      accountId: editingVariant.accountId,
                      title: variantDraft.title,
                      body: variantDraft.body,
                      mode: variantDraft.mode,
                      engine: variantDraft.engine,
                      manuallyEdited: true
                    })
                    setDrawer(null)
                    await reload(active.id)
                    notify(t('Channel variant saved', '渠道版本已保存'))
                  })
                }
              >
                <Check />
                {t('Save variant', '保存版本')}
              </button>
            </>
          }
        >
          <div className="form">
            <div className="row">
              <AccountName
                account={
                  accounts.find((a) => a.id === editingVariant.accountId) ?? {
                    id: editingVariant.accountId,
                    platform: editingVariant.platform,
                    label: editingVariant.accountLabel,
                    handle: editingVariant.accountHandle
                  }
                }
              />
            </div>
            <label>
              {t('Channel title (when required)', '渠道标题（按平台要求）')}
              <input
                value={variantDraft.title}
                onChange={(e) => setVariantDraft({ ...variantDraft, title: e.target.value })}
              />
            </label>
            <label>
              {t('Native channel copy', '渠道原生文案')}
              <textarea
                rows={7}
                value={variantDraft.body}
                onChange={(e) => setVariantDraft({ ...variantDraft, body: e.target.value })}
              />
            </label>
            {!editingVariant.manualOnly && (
              <>
                <label>
                  {t('Publishing engine', '发布引擎')}
                  <EngineCombobox
                    value={variantDraft.engine}
                    onChange={(eng: string) => setVariantDraft({ ...variantDraft, engine: eng })}
                  />
                </label>
                <label>
                  {t('Delivery mode', '发布模式')}
                  <select
                    value={variantDraft.mode}
                    onChange={(e) =>
                      setVariantDraft({ ...variantDraft, mode: e.target.value as 'publish' | 'draft' })
                    }
                  >
                    <option value="publish">{t('Publish publicly', '公开发布')}</option>
                    <option value="draft">{t('Save as platform draft', '存草稿箱')}</option>
                  </select>
                </label>
              </>
            )}
          </div>
        </Drawer>
      )}

      {drawer?.kind === 'stage' && active && (
        <Drawer
          title={t('Stage compliant channels for DSphere Browser', '送审合规渠道至 DSphere 浏览器')}
          close={() => setDrawer(null)}
          actions={
            <button
              type="button"
              className="primary"
              disabled={!stageAccounts.length}
              onClick={() =>
                run(async () => {
                  const staged = await call('campaign.stageBatch', {
                    brand: brand(),
                    campaignId: active.id,
                    accountIds: stageAccounts,
                    baseScheduledAt: staggerMinutes > 0 ? Date.now() + 5 * 60_000 : null,
                    staggerMinutes
                  })
                  setDrawer(null)
                  if (staged.staged.length > 0) {
                    openQueueComposer({ accounts: staged.staged.map((s) => s.accountId) })
                    notify(
                      t(
                        `Staged ${staged.staged.length} compliant channel(s) for DSphere review.`,
                        `已备妥 ${staged.staged.length} 个合规渠道，请审核并批准。`
                      )
                    )
                  }
                })
              }
            >
              <DS />
              {t('Stage for DSphere review', '送审至 DSphere 队列')}
            </button>
          }
        >
          <div className="form">
            <small className="row" style={{ gap: 5, flexWrap: 'wrap' }}>
              <DS />
              <span>
                {t(
                  'Only compliant automated channels are staged. Final submission requires explicit per-post approval in DSphere Browser.',
                  '仅合规且支持自动化的渠道会送审。最终发布仍需在 DSphere 浏览器中逐条确认批准。'
                )}
              </span>
            </small>
            <label>
              {t('Compliant accounts to stage', '待送审合规账号')}
              <AccountMultiCombobox
                accounts={accounts.filter((a) =>
                  active.variants.some(
                    (v) => v.accountId === a.id && !v.manualOnly && v.compliance.passed && v.body.trim()
                  )
                )}
                values={stageAccounts}
                onChange={setStageAccounts}
                onlineInstances={onlineInstances}
                isAutomated={accountAutomated}
                ariaLabel={t('Compliant accounts to stage', '待送审合规账号')}
              />
            </label>
            <label>
              {t('Matrix stagger interval (minutes)', '矩阵错峰间隔（分钟）')}
              <input
                type="number"
                min={0}
                max={1440}
                value={staggerMinutes}
                onChange={(e) => setStaggerMinutes(Math.max(0, Number(e.target.value) || 0))}
              />
            </label>
          </div>
        </Drawer>
      )}
    </div>
  )
}
