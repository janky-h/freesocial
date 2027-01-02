import { useEffect, useRef, useState } from 'react'
import {
  Check,
  Download,
  ExternalLink,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  Undo2,
  UserPlus
} from 'lucide-react'
import { useBrowserStatus } from './browser'
import {
  Counter,
  Field,
  Issues,
  MediaList,
  MediaPicker,
  ModePicker,
  TimeInput,
  VariantAccount,
  deliveryLabel,
  fromLocalInput,
  replacePhrase,
  toLocalInput,
  useEngineCheck,
  when,
  type Campaign,
  type Mode,
  type Variant
} from './campaignParts'
import { CampaignReview, reviewable } from './CampaignReview'
import { AccountMultiCombobox, EngineCombobox, OptionCombobox } from './Combobox'
import { ConfirmDialog, Drawer } from './Drawer'
import { DS } from './Identity'
import { Engines, Identity, accountAutomated } from './Social'
import type { CampaignPrefill } from './state'
import { brand, call, errorMessage, go, notify, openJob, run, set, state, t } from './state'

type Sheet =
  | null
  | {
      kind: 'create'
      title: string
      pillar: string
      brief: string
      sourceUrl: string
      citations?: CampaignPrefill['citations']
      assetIds?: string[]
    }
  | { kind: 'source' }
  | { kind: 'accounts' }
  | { kind: 'adapt' }
  | { kind: 'delete' }
  | { kind: 'variant'; v: Variant }
  | { kind: 'review'; only?: string }

const PENDING = ['scheduled', 'preparing', 'needs_user', 'uncertain']

export function Campaigns() {
  const { data, socialTick, profile, campaignPrefill, campaignFocus, activeJobs } = state()
  const [list, setList] = useState<Campaign[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [selectedId, setSelectedId] = useState(campaignFocus)
  const [sheet, setSheet] = useState<Sheet>(null)
  const latest = useRef(0)

  const accounts = data?.accounts ?? []
  const defaultEngine = profile || data?.automationBinding?.engine || ''

  async function reload() {
    const active = brand()
    const ticket = ++latest.current
    try {
      const rows = await call('campaign.list', { brand: active })
      if (brand() !== active || ticket !== latest.current) return
      setList(rows)
      setFailed(false)
    } catch (e) {
      if (ticket === latest.current) setFailed(true)
      throw e
    }
  }
  function saved(c: Campaign) {
    latest.current++
    setList((rows) => [c, ...(rows ?? []).filter((r) => r.id !== c.id)])
    setSelectedId(c.id)
    setSheet(null)
  }

  useEffect(() => {
    void reload().catch(() => {})
  }, [data?.active, socialTick, activeJobs.map((j) => j.id + j.stage).join()])

  useEffect(() => {
    if (!campaignFocus) return
    setSelectedId(campaignFocus)
    set({ campaignFocus: '' })
    void reload().catch(() => {})
  }, [campaignFocus])

  useEffect(() => {
    if (!campaignPrefill) return
    setSheet({
      kind: 'create',
      title: campaignPrefill.title.slice(0, 160),
      pillar: campaignPrefill.pillar || '',
      brief: campaignPrefill.brief.slice(0, 30000),
      citations: campaignPrefill.citations,
      sourceUrl: campaignPrefill.sourceUrl || '',
      assetIds: campaignPrefill.assetIds
    })
    set({ campaignPrefill: null })
  }, [campaignPrefill])

  const active = list?.find((c) => c.id === selectedId) ?? list?.[0] ?? null
  const close = () => setSheet(null)
  const automated = active?.variants.filter((v) => !v.manualOnly) ?? []
  const manual = active?.variants.filter((v) => v.manualOnly) ?? []
  const readyCount = automated.filter(reviewable).length
  const adaptable = active?.variants.filter((v) => !v.locked && !v.manuallyEdited) ?? []
  const remaining = accounts.filter((a) => !active?.variants.some((v) => v.accountId === a.id))
  const pending = !!active?.variants.some((v) => v.delivery && PENDING.includes(v.delivery.state))

  const card = (v: Variant) => (
    <VariantCard
      key={v.id}
      campaign={active!}
      v={v}
      defaultEngine={defaultEngine}
      edit={() => setSheet({ kind: 'variant', v })}
      review={() => setSheet({ kind: 'review', only: v.accountId })}
      saved={saved}
    />
  )

  return (
    <div className="opsStack" style={{ gap: 14 }}>
      <div className="opsCardHead campHead">
        <div>
          <h2>{t('Campaigns · 1-to-N Multi-Channel Matrix', '内容企划 · 一源多端矩阵')}</h2>
          <small>
            {t(
              'Prepare one version per account, check it, then approve exactly what gets published.',
              '为每个账号准备独立版本，检查通过后按审核内容原样发布。'
            )}
          </small>
        </div>
        <div className="row campWrap">
          {list && list.length > 0 && active && (
            <div className="campSelect">
              <OptionCombobox
                ariaLabel={t('Select campaign', '选择企划')}
                value={active.id}
                onChange={setSelectedId}
                options={list.map((c) => ({
                  id: c.id,
                  label: c.title,
                  meta: `${c.variants.filter((v) => v.delivery?.state === 'verified').length}/${c.variants.length}`
                }))}
              />
            </div>
          )}
          <button
            type="button"
            className="primary sm"
            onClick={() => setSheet({ kind: 'create', title: '', pillar: '', brief: '', sourceUrl: '' })}
          >
            <Plus />
            {t('New campaign', '新建企划')}
          </button>
        </div>
      </div>

      {failed && (
        <div className="opsLintBar danger" role="alert">
          <span>{t('Could not load campaigns.', '无法加载内容企划。')}</span>
          <button type="button" className="sm" onClick={() => run(reload)}>
            {t('Try again', '重试')}
          </button>
        </div>
      )}

      {active ? (
        <div className="opsSideMain">
          <article className="opsCard">
            <div className="opsCardHead">
              <h3>
                {t('Source brief', '主创意简报')}{' '}
                <span className="opsPill">v{active.sourceRevision}</span>
              </h3>
              <div className="row" style={{ gap: 4 }}>
                <button type="button" className="sm ghost" onClick={() => setSheet({ kind: 'source' })}>
                  <Pencil />
                  {t('Edit brief', '编辑简报')}
                </button>
                <button
                  type="button"
                  className="sm ghost"
                  aria-label={t('Delete campaign', '删除企划')}
                  title={
                    pending
                      ? t('Finish or cancel pending posts first', '请先完成或取消进行中的发布任务')
                      : t('Delete campaign', '删除企划')
                  }
                  disabled={pending}
                  onClick={() => setSheet({ kind: 'delete' })}
                >
                  <Trash2 />
                </button>
              </div>
            </div>
            <strong>{active.title}</strong>
            {active.pillar && (
              <span className="opsPill info" style={{ alignSelf: 'flex-start' }}>
                {active.pillar}
              </span>
            )}
            <p className="campCopy scroll">
              {active.sourceBrief || t('No source brief written yet.', '尚未填写主创意简报。')}
            </p>
            <MediaList ids={active.assetIds} />
            <Issues issues={active.sourceCompliance.issues} />
            <button
              type="button"
              className="primary"
              disabled={!readyCount}
              onClick={() => setSheet({ kind: 'review' })}
            >
              <DS />
              {t(`Review and publish (${readyCount})`, `审核并发布（${readyCount}）`)}
            </button>
            {!readyCount && automated.some((v) => !v.locked) && (
              <small>
                {t(
                  'Fix the issues on at least one account to continue.',
                  '请先解决至少一个账号的问题。'
                )}
              </small>
            )}
            <div className="row campWrap">
              {adaptable.length > 0 && active.sourceBrief.trim() && (
                <button type="button" className="sm" onClick={() => setSheet({ kind: 'adapt' })}>
                  <Sparkles />
                  {t('Adapt all with AI', 'AI 批量改写')}
                </button>
              )}
              {remaining.length > 0 && (
                <button type="button" className="sm" onClick={() => setSheet({ kind: 'accounts' })}>
                  <UserPlus />
                  {t('Add accounts', '添加账号')}
                </button>
              )}
            </div>
          </article>

          <div className="opsStack" style={{ gap: 14 }}>
            {automated.length > 0 && <div className="opsGrid2 campGrid">{automated.map(card)}</div>}
            {manual.length > 0 && (
              <>
                <div>
                  <h3 className="campHeading">{t('Manual export', '手动导出')}</h3>
                  <small>
                    {t(
                      'These platforms are not automated. Export the package and post it yourself.',
                      '这些平台不支持自动发布。请导出素材包后自行发布。'
                    )}
                  </small>
                </div>
                <div className="opsGrid2 campGrid">{manual.map(card)}</div>
              </>
            )}
            {active.variants.length === 0 && (
              <article className="opsCard">
                <small>
                  {accounts.length
                    ? t(
                        'Add accounts to prepare a version for each one.',
                        '添加账号后即可为每个账号准备版本。'
                      )
                    : t('Add an account in Accounts first.', '请先在“账号管理”中添加账号。')}
                </small>
                {!accounts.length && (
                  <button type="button" className="sm" onClick={() => go('accounts')}>
                    {t('Manage accounts', '管理账号')}
                  </button>
                )}
              </article>
            )}
          </div>
        </div>
      ) : (
        list && (
          <article className="opsCard">
            <h3>{t('No campaigns yet', '尚未创建内容企划')}</h3>
            <small>
              {t(
                'Create a campaign here, or choose Publish on a content chat. Every post is reviewed here before it goes out.',
                '在此新建企划，或在对话会话中点击“发布”。所有内容都会先在这里审核再发布。'
              )}
            </small>
          </article>
        )
      )}

      {sheet?.kind === 'create' && (
        <CreateSheet initial={sheet} engine={defaultEngine} close={close} saved={saved} />
      )}
      {active && sheet?.kind === 'source' && (
        <SourceSheet campaign={active} close={close} saved={saved} />
      )}
      {active && sheet?.kind === 'variant' && (
        <VariantSheet
          campaign={active}
          v={sheet.v}
          defaultEngine={defaultEngine}
          close={close}
          saved={saved}
        />
      )}
      {active && sheet?.kind === 'review' && (
        <CampaignReview
          campaign={active}
          defaultEngine={defaultEngine}
          only={sheet.only}
          close={close}
        />
      )}
      {active && (sheet?.kind === 'accounts' || sheet?.kind === 'adapt') && (
        <AccountsSheet
          kind={sheet.kind}
          campaign={active}
          choices={
            sheet.kind === 'accounts'
              ? remaining
              : accounts.filter((a) => adaptable.some((v) => v.accountId === a.id))
          }
          defaultEngine={adaptable.find((v) => v.engine)?.engine || defaultEngine}
          close={close}
          saved={saved}
        />
      )}
      {active && sheet?.kind === 'delete' && (
        <ConfirmDialog
          title={t('Delete this campaign?', '删除这个企划？')}
          message={t(
            `“${active.title}” and all its versions will be removed. Published posts, delivery history and library media are kept.`,
            `“${active.title}”及其所有版本将被删除。已发布内容、发布记录和素材库文件会保留。`
          )}
          confirmLabel={t('Delete campaign', '删除企划')}
          close={close}
          onConfirm={() =>
            run(async () => {
              await call('campaign.delete', { brand: brand(), id: active.id })
              close()
              await reload()
              notify(t('Campaign deleted', '企划已删除'))
            })
          }
        />
      )}
    </div>
  )
}

function VariantCard({
  campaign,
  v,
  defaultEngine,
  edit,
  review,
  saved
}: {
  campaign: Campaign
  v: Variant
  defaultEngine: string
  edit: () => void
  review: () => void
  saved: (c: Campaign) => void
}) {
  const account = state((s) => s.data?.accounts.find((a) => a.id === v.accountId))
  const live = state((s) => s.activeJobs.find((j) => j.id === v.delivery?.id))
  const engine = v.engine || defaultEngine
  const status =
    v.delivery &&
    deliveryLabel(live ? (live.stage === 'waiting-auth' ? 'needs_user' : 'preparing') : v.delivery.state)
  const unbound = !v.manualOnly && !v.locked && account && !accountAutomated(account)

  return (
    <article className={'opsVariantCard' + (v.manualOnly ? ' manual' : '')} data-account={v.accountId}>
      <div className="opsCardHead">
        <VariantAccount v={v} />
        <div className="row campWrap" style={{ gap: 6 }}>
          {v.sourceStale && !v.locked && (
            <span className="opsPill info">
              {t(
                `Source updated (v${v.sourceRevisionAtEdit}→v${campaign.sourceRevision})`,
                `主简报已更新（v${v.sourceRevisionAtEdit}→v${campaign.sourceRevision}）`
              )}
            </span>
          )}
          {status && <span className={'opsPill ' + status.tone}>{status.label}</span>}
          {!v.locked && !(v.alreadyDrafted && v.compliance.passed) && (
            <span className={'opsPill ' + (v.compliance.passed ? 'ok' : 'danger')}>
              {v.compliance.passed
                ? t('Ready', '就绪')
                : t(`${v.compliance.blocking} to fix`, `${v.compliance.blocking} 项待处理`)}
            </span>
          )}
        </div>
      </div>

      {v.title && <strong>{v.title}</strong>}
      {v.body && <p className="campCopy clamp">{v.body}</p>}
      <MediaList ids={v.assetIds} />

      {!v.locked && (
        <Issues
          issues={v.compliance.issues}
          rules={v.rules}
          onReplace={(i) =>
            run(async () =>
              saved(
                await call('campaign.saveVariant', {
                  brand: brand(),
                  campaignId: campaign.id,
                  accountId: v.accountId,
                  expected: v.fingerprint,
                  title: replacePhrase(v.title, i.phrase, i.replacement),
                  body: replacePhrase(v.body, i.phrase, i.replacement),
                  mode: v.mode,
                  engine: v.engine,
                  staggerMinutes: v.staggerMinutes
                })
              )
            )
          }
        />
      )}
      {unbound && (
        <div className="opsLintBar warn">
          <span>
            {t('Connect this account to DSphere Browser to publish.', '关联 DSphere 浏览器后才能发布。')}
          </span>
          <button type="button" className="sm" onClick={() => go('accounts')}>
            {t('Accounts', '账号管理')}
          </button>
        </div>
      )}

      {!v.manualOnly && (
        <div className="row campWrap">
          {engine ? <Identity id={engine} /> : <small>{t('No engine chosen', '未选择引擎')}</small>}
          <span className="opsPill">
            {(v.locked ? v.delivery!.mode : v.mode) === 'draft'
              ? t('Platform draft', '平台草稿')
              : t('Public', '公开')}
          </span>
          <small>
            {v.locked
              ? when(v.delivery!.at)
              : v.scheduledAt
                ? when(v.scheduledAt)
                : t('When approved', '批准后立即执行')}
          </small>
        </div>
      )}

      <div className="row campWrap campActions">
        {!v.locked && (
          <button type="button" className="sm" onClick={edit}>
            <Pencil />
            {t('Edit', '编辑')}
          </button>
        )}
        {reviewable(v) && !unbound && (
          <button type="button" className="sm" onClick={review}>
            {t('Review', '审核')}
          </button>
        )}
        {v.delivery && (
          <button type="button" className="sm ghost" onClick={() => openJob(v.delivery!.id)}>
            <ExternalLink />
            {t('View in queue', '查看发布任务')}
          </button>
        )}
        {v.manualOnly && (
          <button
            type="button"
            className="sm"
            disabled={!v.compliance.passed}
            onClick={() =>
              run(async () => {
                const staged = await call('campaign.stageBatch', {
                  brand: brand(),
                  campaignId: campaign.id,
                  accountIds: [v.accountId]
                })
                const row = staged.staged[0]
                if (!row) throw new Error('stale')
                const exported = await call('export.prepare', {
                  brand: brand(),
                  id: row.docId,
                  revision: row.revision
                })
                if (exported) notify(t('Exported · ', '已导出 · ') + exported.name)
              })
            }
          >
            <Download />
            {t('Export', '导出')}
          </button>
        )}
      </div>
    </article>
  )
}

type SheetProps = { close: () => void; saved: (c: Campaign) => void }

function CreateSheet({
  initial,
  engine,
  close,
  saved
}: SheetProps & {
  initial: Extract<Sheet, { kind: 'create' }>
  engine: string
}) {
  const accounts = state((s) => s.data?.accounts) ?? []
  const browser = useBrowserStatus()
  const [form, setForm] = useState(initial)
  const [media, setMedia] = useState<string[]>(initial.assetIds ?? [])
  const [picked, setPicked] = useState(() => accounts.slice(0, 4).map((a) => a.id))
  return (
    <Drawer
      title={t('New campaign', '新建企划')}
      size="wide"
      close={close}
      actions={
        <button
          type="button"
          className="primary"
          disabled={!form.title.trim()}
          onClick={() =>
            run(async () => {
              saved(
                await call('campaign.create', {
                  brand: brand(),
                  title: form.title.trim(),
                  pillar: form.pillar.trim(),
                  sourceBrief: form.brief,
                  sourceUrl: form.sourceUrl,
                  citations: form.citations,
                  assetIds: media,
                  accountIds: picked,
                  engine
                })
              )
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
        <SourceFields form={form} setForm={(f) => setForm({ ...form, ...f })} />
        <Field label={t('Target accounts', '目标账号')}>
          <AccountMultiCombobox
            accounts={accounts}
            values={picked}
            onChange={(ids) => setPicked(ids.slice(0, 20))}
            onlineInstances={(browser?.instances ?? []).map((i) => i.id)}
            isAutomated={accountAutomated}
            ariaLabel={t('Target accounts in this campaign', '参与本企划的目标账号')}
          />
        </Field>
        <MediaPicker ids={media} onChange={setMedia} />
      </div>
    </Drawer>
  )
}

type Source = { title: string; pillar: string; brief: string }
function SourceFields({ form, setForm }: { form: Source; setForm: (f: Source) => void }) {
  return (
    <>
      <label>
        {t('Campaign title', '企划标题')}
        <input
          name="campaignTitle"
          maxLength={160}
          value={form.title}
          placeholder={t('e.g. Spring launch', '如：春季新品发布')}
          onChange={(e) => setForm({ ...form, title: e.target.value })}
        />
      </label>
      <label>
        {t('Content pillar (optional)', '内容栏目（可选）')}
        <input
          maxLength={80}
          value={form.pillar}
          onChange={(e) => setForm({ ...form, pillar: e.target.value })}
        />
      </label>
      <label>
        {t('Source brief', '主创意简报')}
        <textarea
          name="campaignBrief"
          rows={8}
          maxLength={30000}
          value={form.brief}
          placeholder={t('Key message, facts and angle…', '输入关键信息、事实与切入角度…')}
          onChange={(e) => setForm({ ...form, brief: e.target.value })}
        />
      </label>
    </>
  )
}

function SourceSheet({ campaign, close, saved }: SheetProps & { campaign: Campaign }) {
  const [revision] = useState(campaign.sourceRevision)
  const [form, setForm] = useState<Source>({
    title: campaign.title,
    pillar: campaign.pillar,
    brief: campaign.sourceBrief
  })
  return (
    <Drawer
      title={t(`Edit source brief (v${revision})`, `编辑主创意简报（v${revision}）`)}
      size="wide"
      close={close}
      actions={
        <button
          type="button"
          className="primary"
          disabled={!form.title.trim()}
          onClick={() =>
            run(async () => {
              const next = await call('campaign.updateSource', {
                brand: brand(),
                id: campaign.id,
                expectedRevision: revision,
                title: form.title.trim(),
                pillar: form.pillar.trim(),
                sourceBrief: form.brief
              })
              saved(next)
              notify(
                t(
                  `Source updated to v${next.sourceRevision}. Account versions are unchanged.`,
                  `主简报已更新至 v${next.sourceRevision}，各账号版本保持不变。`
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
        <SourceFields form={form} setForm={setForm} />
      </div>
    </Drawer>
  )
}

function AccountsSheet({
  kind,
  campaign,
  choices,
  defaultEngine,
  close,
  saved
}: SheetProps & {
  kind: 'accounts' | 'adapt'
  campaign: Campaign
  choices: NonNullable<ReturnType<typeof state.getState>['data']>['accounts']
  defaultEngine: string
}) {
  const browser = useBrowserStatus()
  const engineReady = useEngineCheck()
  const [picked, setPicked] = useState(kind === 'adapt' ? choices.map((a) => a.id) : [])
  const [engine, setEngine] = useState(defaultEngine)
  const adapt = kind === 'adapt'
  const label = adapt ? t('Accounts to adapt', '要改写的账号') : t('Accounts to add', '要添加的账号')
  return (
    <Drawer
      title={adapt ? t('Adapt all with AI', 'AI 批量改写') : t('Add accounts', '添加账号')}
      close={close}
      actions={
        <button
          type="button"
          className="primary"
          disabled={!picked.length || (adapt && !engineReady(engine))}
          onClick={() =>
            run(async () => {
              const input = { brand: brand(), campaignId: campaign.id, accountIds: picked, engine }
              if (!adapt) return saved(await call('campaign.addAccounts', input))
              const res = await call('campaign.adaptAll', input)
              saved(res.campaign)
              if (res.failed.length)
                notify(
                  t(
                    `${res.adapted.length} adapted, ${res.failed.length} unchanged. `,
                    `已改写 ${res.adapted.length} 条，${res.failed.length} 条未改动。`
                  ) + errorMessage(res.failed[0].error),
                  true
                )
              else notify(t('Copy adapted. Review each version.', '文案已改写，请逐条审核。'))
            })
          }
        >
          {adapt ? <Sparkles /> : <Check />}
          {adapt ? t('Generate copy…', '生成文案…') : t('Add', '添加')}
        </button>
      }
    >
      <div className="form">
        {adapt && (
          <small>
            {t(
              'Generated copy replaces the text of the selected versions. Versions you edited yourself are excluded.',
              '生成的文案将替换所选版本的文字。你手动编辑过的版本不在此列。'
            )}
          </small>
        )}
        <Field label={label}>
          <AccountMultiCombobox
            accounts={choices}
            values={picked}
            onChange={setPicked}
            onlineInstances={(browser?.instances ?? []).map((i) => i.id)}
            isAutomated={accountAutomated}
            ariaLabel={label}
          />
        </Field>
        {adapt && (
          <Field label={t('Writing engine', '写作引擎')}>
            <Engines id={engine} pick={setEngine} />
          </Field>
        )}
      </div>
    </Drawer>
  )
}

function VariantSheet({
  campaign,
  v,
  defaultEngine,
  close,
  saved
}: SheetProps & { campaign: Campaign; v: Variant; defaultEngine: string }) {
  const engineReady = useEngineCheck()
  const [title, setTitle] = useState(v.title)
  const [body, setBody] = useState(v.body)
  const [media, setMedia] = useState(v.assetIds)
  const [mode, setMode] = useState<Mode>(v.mode)
  const [engine, setEngine] = useState(v.engine || defaultEngine)
  const [writer, setWriter] = useState(v.engine || defaultEngine)
  const [time, setTime] = useState(toLocalInput(v.scheduledAt))
  const [issues, setIssues] = useState(v.compliance.issues)
  const [undo, setUndo] = useState<{ title: string; body: string } | null>(null)
  const [generated, setGenerated] = useState<{ title: string; body: string } | null>(null)

  useEffect(() => {
    let live = true
    const timer = setTimeout(() => {
      call('campaign.check', { brand: brand(), accountId: v.accountId, title, body, assetIds: media })
        .then((r) => live && setIssues(r.issues))
        .catch(() => {})
    }, 150)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [title, body, media])

  const edited =
    generated && generated.title === title && generated.body === body
      ? false
      : v.manuallyEdited || title !== v.title || body !== v.body

  return (
    <Drawer
      title={t('Edit version', '编辑版本')}
      size="wide"
      close={close}
      actions={
        <button
          type="button"
          className="primary"
          onClick={() =>
            run(async () => {
              saved(
                await call('campaign.saveVariant', {
                  brand: brand(),
                  campaignId: campaign.id,
                  accountId: v.accountId,
                  expected: v.fingerprint,
                  title: title.trim(),
                  body: body.trim(),
                  mode,
                  engine: v.manualOnly ? '' : engine,
                  scheduledAt: v.manualOnly ? null : fromLocalInput(time),
                  assetIds: media,
                  manuallyEdited: edited
                })
              )
              notify(t('Version saved', '版本已保存'))
            })
          }
        >
          <Check />
          {t('Save version', '保存版本')}
        </button>
      }
    >
      <div className="form queueComposer">
        <div className="row">
          <VariantAccount v={v} />
        </div>
        {v.sourceStale && (
          <details className="campSource">
            <summary>{t('Show the updated source brief', '查看更新后的主简报')}</summary>
            <p className="campCopy scroll">{campaign.sourceBrief}</p>
          </details>
        )}
        {campaign.sourceBrief.trim() && (
          <Field label={t('Writing engine', '写作引擎')}>
            <div className="row">
              <div style={{ flex: 1, minWidth: 0 }}>
                <EngineCombobox
                  value={writer}
                  onChange={setWriter}
                  ariaLabel={t('Writing engine', '写作引擎')}
                />
              </div>
              <button
                type="button"
                disabled={!engineReady(writer)}
                onClick={() =>
                  run(async () => {
                    const next = await call('campaign.adapt', {
                      brand: brand(),
                      campaignId: campaign.id,
                      accountId: v.accountId,
                      engine: writer
                    })
                    setUndo({ title, body })
                    setGenerated({ title: next.title, body: next.body })
                    setTitle(next.title)
                    setBody(next.body)
                  })
                }
              >
                <Sparkles />
                {t('Adapt with AI…', 'AI 改写…')}
              </button>
              {undo && (
                <button
                  type="button"
                  className="ghost"
                  onClick={() => {
                    setTitle(undo.title)
                    setBody(undo.body)
                    setUndo(null)
                  }}
                >
                  <Undo2 />
                  {t('Undo', '撤销')}
                </button>
              )}
            </div>
          </Field>
        )}
        {v.rules.title > 0 && (
          <label>
            <span className="row">
              {t('Title', '标题')}
              <span className="push" />
              <Counter text={title} limit={v.rules.title} />
            </span>
            <input
              name="variantTitle"
              maxLength={240}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
        )}
        <label>
          <span className="row">
            {t('Text', '正文')}
            <span className="push" />
            <Counter text={body} limit={v.rules.limit} />
          </span>
          <textarea
            name="variantBody"
            rows={10}
            maxLength={30000}
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
        </label>
        <MediaPicker ids={media} onChange={setMedia} rules={v.rules} />
        <div className="opsStack" aria-live="polite">
          {issues.length ? (
            <Issues
              issues={issues}
              rules={v.rules}
              onReplace={(i) => {
                setTitle(replacePhrase(title, i.phrase, i.replacement))
                setBody(replacePhrase(body, i.phrase, i.replacement))
              }}
            />
          ) : (
            <div className="opsLintBar ok">{t('All checks passed', '全部检查通过')}</div>
          )}
        </div>
        {!v.manualOnly && (
          <section className="formSection campDelivery">
            <ModePicker value={mode} onChange={setMode} draft={v.rules.draft} />
            <div className="campPair">
              <Field label={t('Publishing engine', '发布引擎')}>
                <EngineCombobox
                  value={engine}
                  onChange={setEngine}
                  placement="up"
                  ariaLabel={t('Publishing engine', '发布引擎')}
                />
              </Field>
              <Field label={t('Planned time (optional)', '计划时间（可选）')}>
                <TimeInput value={time} onChange={setTime} label={t('Planned time', '计划时间')} />
              </Field>
            </div>
          </section>
        )}
      </div>
    </Drawer>
  )
}
