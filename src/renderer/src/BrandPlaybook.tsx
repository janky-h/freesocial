import { useEffect, useState } from 'react'
import {
  BookOpen,
  Check,
  ChevronRight,
  FileCheck2,
  Globe,
  Layers,
  MessageSquareText,
  Pencil,
  Plus,
  Shield,
  Sparkles,
  Trash2
} from 'lucide-react'
import type { Output } from '../../shared/api'
import { PlatformCombobox, PlatformMultiCombobox } from './Combobox'
import { Drawer } from './Drawer'
import { AccountName } from './Identity'
import { brand, call, notify, run, state, t } from './state'
import './operations.css'

type Playbook = Output<'playbook.get'>
type Rule = Playbook['rules'][number]
type Fact = Playbook['facts'][number]
type Faq = Playbook['faqs'][number]
type Tab = 'voice' | 'compliance' | 'facts' | 'faqs'

const RULE_PLATFORMS = ['douyin', 'xiaohongshu', 'weixin-official', 'tiktok', 'facebook']

export function BrandPlaybook() {
  const { data, socialTick } = state()
  const [pb, setPb] = useState<Playbook | null>(null)
  const [tab, setTab] = useState<Tab>('voice')
  const [drawer, setDrawer] = useState<
    | null
    | { kind: 'voice' }
    | { kind: 'rule'; editingId?: string }
    | { kind: 'fact'; editingId?: string }
    | { kind: 'faq'; editingId?: string }
    | { kind: 'lint' }
  >(null)

  const [positioning, setPositioning] = useState('')
  const [toneText, setToneText] = useState('')
  const [rulePhrase, setRulePhrase] = useState('')
  const [ruleReplace, setRuleReplace] = useState('')
  const [ruleCategory, setRuleCategory] = useState<Rule['category']>('ad-law')
  const [ruleSeverity, setRuleSeverity] = useState<'block' | 'warn'>('block')
  const [rulePlatforms, setRulePlatforms] = useState<string[]>([
    'douyin',
    'xiaohongshu',
    'weixin-official'
  ])
  const [factLabel, setFactLabel] = useState('')
  const [factValue, setFactValue] = useState('')
  const [faqTitle, setFaqTitle] = useState('')
  const [faqKeywords, setFaqKeywords] = useState('')
  const [faqAnswer, setFaqAnswer] = useState('')
  const [lintPlatform, setLintPlatform] = useState('xiaohongshu')
  const [lintText, setLintText] = useState('')
  const [lintResult, setLintResult] = useState<Output<'playbook.lint'> | null>(null)

  async function reload() {
    const active = brand()
    const res = await call('playbook.get', { brand: active })
    if (brand() === active) setPb(res)
  }

  useEffect(() => {
    void reload().catch(() => {})
  }, [data?.active, socialTick])

  if (!pb) {
    return (
      <section className="view quietPage">
        <div className="viewInner">
          <small>{t('Loading Brand Playbook…', '正在加载品牌大脑…')}</small>
        </div>
      </section>
    )
  }

  const activeBrand = data?.brands.find((b) => b.id === data.active)?.name ?? ''
  const totalPct = Math.max(
    pb.pillars.reduce((sum, p) => sum + p.targetPct, 0),
    1
  )

  async function persist(next: Playbook, toast: string) {
    const saved = await call('playbook.save', {
      brand: brand(),
      expectedRevision: pb!.revision,
      positioning: next.positioning,
      toneTags: next.toneTags,
      languages: next.languages,
      pillars: next.pillars,
      rules: next.rules,
      facts: next.facts,
      faqs: next.faqs
    })
    setPb(saved)
    setDrawer(null)
    notify(toast)
  }

  function openVoiceDrawer() {
    setPositioning(pb!.positioning)
    setToneText(pb!.toneTags.join(', '))
    setDrawer({ kind: 'voice' })
  }

  function openRuleDrawer(rule?: Rule) {
    setRulePhrase(rule?.phrase ?? '')
    setRuleReplace(rule?.replacement ?? '')
    setRuleCategory(rule?.category ?? 'ad-law')
    setRuleSeverity(rule?.severity ?? 'block')
    setRulePlatforms(
      rule?.platforms.length ? rule.platforms : ['douyin', 'xiaohongshu', 'weixin-official']
    )
    setDrawer({ kind: 'rule', editingId: rule?.id })
  }

  function openFactDrawer(fact?: Fact) {
    setFactLabel(fact?.label ?? '')
    setFactValue(fact?.value ?? '')
    setDrawer({ kind: 'fact', editingId: fact?.id })
  }

  function openFaqDrawer(faq?: Faq) {
    setFaqTitle(faq?.title ?? '')
    setFaqKeywords(faq ? faq.keywords.join(', ') : '')
    setFaqAnswer(faq?.answer ?? '')
    setDrawer({ kind: 'faq', editingId: faq?.id })
  }

  return (
    <section className="view quietPage">
      <div className="viewInner">
        <div
          className="segmented quietTabs"
          role="tablist"
          aria-label={t('Brand Playbook sections', '品牌大脑分区')}
        >
          <button
            type="button"
            role="tab"
            aria-pressed={tab === 'voice'}
            onClick={() => setTab('voice')}
          >
            <BookOpen />
            {t('Voice & Pillars', '品牌定位')}
          </button>
          <button
            type="button"
            role="tab"
            aria-pressed={tab === 'compliance'}
            onClick={() => setTab('compliance')}
          >
            <Shield />
            {t('Compliance', '合规规则')}
            <small className="quietCount">{pb.rules.length}</small>
          </button>
          <button
            type="button"
            role="tab"
            aria-pressed={tab === 'facts'}
            onClick={() => setTab('facts')}
          >
            <FileCheck2 />
            {t('Product Facts', '产品事实')}
            <small className="quietCount">{pb.facts.length}</small>
          </button>
          <button type="button" role="tab" aria-pressed={tab === 'faqs'} onClick={() => setTab('faqs')}>
            <MessageSquareText />
            {t('FAQ Snippets', '标准 FAQ')}
            <small className="quietCount">{pb.faqs.length}</small>
          </button>
        </div>

        <div className="heading">
          <div>
            <h1>
              {t('Brand Playbook', '品牌大脑')} · {activeBrand}
            </h1>
            <small>
              {t(
                `Revision v${pb.revision} · Saved locally in SQLite · Automatically attached to Content, Campaigns and Reply previews`,
                `版本 v${pb.revision} · 保存在本地 SQLite · 自动应用于内容创作、企划预检与评论回复上下文`
              )}
            </small>
          </div>
          {tab === 'voice' && (
            <button type="button" className="primary" onClick={openVoiceDrawer}>
              <Pencil />
              {t('Edit brand voice', '编辑品牌定位')}
            </button>
          )}
          {tab === 'compliance' && (
            <>
              <button
                type="button"
                onClick={() => {
                  setLintResult(null)
                  setDrawer({ kind: 'lint' })
                }}
              >
                <Shield />
                {t('Test copy', '文案检测')}
              </button>
              <button type="button" className="primary" onClick={() => openRuleDrawer()}>
                <Plus />
                {t('Add rule', '添加规则')}
              </button>
            </>
          )}
          {tab === 'facts' && (
            <button type="button" className="primary" onClick={() => openFactDrawer()}>
              <Plus />
              {t('Add fact', '添加事实')}
            </button>
          )}
          {tab === 'faqs' && (
            <button type="button" className="primary" onClick={() => openFaqDrawer()}>
              <Plus />
              {t('Add FAQ', '添加 FAQ')}
            </button>
          )}
        </div>

        {/* Tab 1: Voice & Pillars — single clean Settings-style list */}
        {tab === 'voice' && (
          <section className="card quietCard">
            <button type="button" className="quietRow" onClick={openVoiceDrawer}>
              <BookOpen className="quietIcon" />
              <div className="quietRowMain">
                <strong>{t('Positioning & Target Audience', '品牌定位与核心受众')}</strong>
                <p>
                  {pb.positioning ||
                    t(
                      'Not configured yet — click to define audience, product differentiators and editorial boundaries.',
                      '尚未配置 — 点击填写核心受众、产品卖点与内容边界。'
                    )}
                </p>
              </div>
              <ChevronRight className="quietChevron" />
            </button>

            <button type="button" className="quietRow" onClick={openVoiceDrawer}>
              <Sparkles className="quietIcon" />
              <div className="quietRowMain">
                <strong>{t('Tone of Voice', '品牌语调')}</strong>
                <div className="quietMetaLine">
                  {pb.toneTags.map((tag) => (
                    <span key={tag} className="quietTag">
                      {tag}
                    </span>
                  ))}
                </div>
              </div>
              <ChevronRight className="quietChevron" />
            </button>

            <div className="quietRow static">
              <Globe className="quietIcon" />
              <div className="quietRowMain">
                <strong>{t('Writing Languages', '创作语言')}</strong>
                <small>{pb.languages.join(' · ')}</small>
              </div>
            </div>

            <div className="quietRow static">
              <Layers className="quietIcon" />
              <div className="quietRowMain">
                <strong>{t('Content Pillar Mix', '内容栏目配比')}</strong>
                <div className="bpPillarBar" style={{ maxWidth: 460, marginTop: 6 }} aria-hidden>
                  {pb.pillars.map((p) => (
                    <span
                      key={p.id}
                      style={{ flex: Math.max(p.targetPct, 1) / totalPct, background: p.color }}
                    />
                  ))}
                </div>
                <div className="quietMetaLine" style={{ marginTop: 6 }}>
                  {pb.pillars.map((p) => (
                    <span key={p.id} className="quietLegendItem">
                      <span className="bpPillarDot" style={{ background: p.color }} />
                      {p.name} · {p.targetPct}%
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </section>
        )}

        {/* Tab 2: Compliance Rules — clean clickable directory rows */}
        {tab === 'compliance' && (
          <section className="card quietCard">
            {pb.rules.length > 0 ? (
              pb.rules.map((r) => (
                <button key={r.id} type="button" className="quietRow" onClick={() => openRuleDrawer(r)}>
                  <Shield className="quietIcon" />
                  <div className="quietRowMain">
                    <div className="quietRowTitle">
                      <strong>{r.phrase}</strong>
                      {r.replacement && <small>→ {r.replacement}</small>}
                    </div>
                    {r.platforms.length > 0 && (
                      <div className="quietMetaLine">
                        {r.platforms.map((pid) => (
                          <AccountName key={pid} platform={pid} />
                        ))}
                      </div>
                    )}
                  </div>
                  <span className={'opsPill ' + (r.severity === 'block' ? 'danger' : 'warn')}>
                    {r.severity === 'block' ? t('Block', '阻断') : t('Warn', '警告')}
                  </span>
                  <ChevronRight className="quietChevron" />
                </button>
              ))
            ) : (
              <div className="empty">
                <Shield />
                <h2>{t('No compliance rules yet', '暂无合规规则')}</h2>
                <p>
                  {t(
                    'Add forbidden phrases to catch ad-law or off-platform terms before approval.',
                    '添加违禁词或导流拦截规则，在提交审批前自动校验文案。'
                  )}
                </p>
              </div>
            )}
          </section>
        )}

        {/* Tab 3: Verified Product Facts */}
        {tab === 'facts' && (
          <section className="card quietCard">
            {pb.facts.length > 0 ? (
              pb.facts.map((f) => (
                <button key={f.id} type="button" className="quietRow" onClick={() => openFactDrawer(f)}>
                  <FileCheck2 className="quietIcon" />
                  <div className="quietRowMain">
                    <strong>{f.label}</strong>
                    <p>{f.value}</p>
                  </div>
                  <small className="quietMono">{f.verifiedAt || '—'}</small>
                  <ChevronRight className="quietChevron" />
                </button>
              ))
            ) : (
              <div className="empty">
                <FileCheck2 />
                <h2>{t('No verified product facts yet', '暂未录入产品事实')}</h2>
                <p>
                  {t(
                    'Add pricing, dimensions and warranty policies so AI copy and replies stay accurate.',
                    '录入经核实的产品参数、售价与售后政策，确保 AI 改写与评论回复准确无误。'
                  )}
                </p>
              </div>
            )}
          </section>
        )}

        {/* Tab 4: FAQ & Approved Reply Snippets */}
        {tab === 'faqs' && (
          <section className="card quietCard">
            {pb.faqs.length > 0 ? (
              pb.faqs.map((f) => (
                <button key={f.id} type="button" className="quietRow" onClick={() => openFaqDrawer(f)}>
                  <MessageSquareText className="quietIcon" />
                  <div className="quietRowMain">
                    <div className="quietRowTitle">
                      <strong>{f.title}</strong>
                      {f.keywords.slice(0, 3).map((kw) => (
                        <span key={kw} className="quietTag">
                          {kw}
                        </span>
                      ))}
                    </div>
                    <p>{f.answer}</p>
                  </div>
                  <ChevronRight className="quietChevron" />
                </button>
              ))
            ) : (
              <div className="empty">
                <MessageSquareText />
                <h2>{t('No FAQ snippets yet', '暂未配置 FAQ 片段')}</h2>
                <p>
                  {t(
                    'Matching FAQ snippets are attached automatically to comment reply previews.',
                    '当评论命中关键词时，对应 FAQ 片段会自动展示在回复预览上下文中。'
                  )}
                </p>
              </div>
            )}
          </section>
        )}

        {/* Right-side Drawers for all creation and modification flows */}
        {drawer?.kind === 'voice' && (
          <Drawer
            title={t('Edit brand voice & positioning', '编辑品牌定位与语调')}
            close={() => setDrawer(null)}
            actions={
              <button
                type="button"
                className="primary"
                onClick={() =>
                  run(() =>
                    persist(
                      {
                        ...pb,
                        positioning: positioning.trim(),
                        toneTags: toneText
                          .split(/[,，]/)
                          .map((s) => s.trim())
                          .filter(Boolean)
                      },
                      t(
                        `Brand Playbook saved (v${pb.revision + 1})`,
                        `品牌大脑已保存（v${pb.revision + 1}）`
                      )
                    )
                  )
                }
              >
                <Check />
                {t(`Save v${pb.revision + 1}`, `保存 v${pb.revision + 1}`)}
              </button>
            }
          >
            <div className="form">
              <label>
                {t('Brand positioning & target audience', '品牌定位与目标受众')}
                <textarea
                  rows={5}
                  value={positioning}
                  placeholder={t(
                    'Describe audience, core differentiators and editorial boundaries…',
                    '描述核心受众、产品差异化卖点与内容边界…'
                  )}
                  onChange={(e) => setPositioning(e.target.value)}
                />
              </label>
              <label>
                {t('Tone descriptors (comma-separated)', '语调标签（逗号分隔）')}
                <input
                  value={toneText}
                  placeholder={t('Warm & grounded, Evidence-first, Zero hype', '克制务实, 数据实测优先')}
                  onChange={(e) => setToneText(e.target.value)}
                />
              </label>
            </div>
          </Drawer>
        )}

        {drawer?.kind === 'rule' && (
          <Drawer
            title={
              drawer.editingId
                ? t('Edit compliance rule', '编辑合规规则')
                : t('Add compliance rule', '添加合规规则')
            }
            close={() => setDrawer(null)}
            actions={
              <>
                {drawer.editingId && (
                  <button
                    type="button"
                    className="ghost"
                    onClick={() =>
                      run(() =>
                        persist(
                          { ...pb, rules: pb.rules.filter((x) => x.id !== drawer.editingId) },
                          t('Compliance rule deleted', '已删除合规规则')
                        )
                      )
                    }
                  >
                    <Trash2 />
                    {t('Delete', '删除')}
                  </button>
                )}
                <button
                  type="button"
                  className="primary"
                  disabled={!rulePhrase.trim()}
                  onClick={() =>
                    run(() => {
                      const nextRule: Rule = {
                        id: drawer.editingId || crypto.randomUUID().slice(0, 8),
                        category: ruleCategory,
                        phrase: rulePhrase.trim(),
                        replacement: ruleReplace.trim(),
                        platforms: rulePlatforms,
                        severity: ruleSeverity
                      }
                      const nextRules = drawer.editingId
                        ? pb.rules.map((r) => (r.id === drawer.editingId ? nextRule : r))
                        : [...pb.rules, nextRule]
                      return persist(
                        { ...pb, rules: nextRules },
                        t('Compliance rule saved', '合规规则已保存')
                      )
                    })
                  }
                >
                  <Check />
                  {t('Save rule', '保存规则')}
                </button>
              </>
            }
          >
            <div className="form">
              <label>
                {t('Forbidden phrase', '违禁词或风险短语')}
                <input
                  value={rulePhrase}
                  placeholder={t('e.g. #1 best / 最保冷', '如：全网第一 / 最保冷')}
                  onChange={(e) => setRulePhrase(e.target.value)}
                />
              </label>
              <label>
                {t('Safe replacement (optional)', '建议替换词（可选）')}
                <input
                  value={ruleReplace}
                  placeholder={t('e.g. 12h chilled / 长效保冷', '如：长效保冷')}
                  onChange={(e) => setRuleReplace(e.target.value)}
                />
              </label>
              <label>
                {t('Rule category', '规则分类')}
                <select
                  value={ruleCategory}
                  onChange={(e) => setRuleCategory(e.target.value as Rule['category'])}
                >
                  <option value="ad-law">{t('Ad-Law Absolute', '广告法极限词')}</option>
                  <option value="diversion">{t('Off-Platform Diversion', '站外导流风险词')}</option>
                  <option value="disclosure">{t('Commercial Disclosure', '商业披露要求')}</option>
                  <option value="custom">{t('Custom Brand Rule', '品牌自定义规则')}</option>
                </select>
              </label>
              <label>
                {t('Severity', '拦截级别')}
                <select
                  value={ruleSeverity}
                  onChange={(e) => setRuleSeverity(e.target.value as 'block' | 'warn')}
                >
                  <option value="block">{t('Block before approval', '阻断提交审批')}</option>
                  <option value="warn">{t('Warn only', '仅警告提示')}</option>
                </select>
              </label>
              <label>
                {t('Applies to platforms', '适用平台')}
                <PlatformMultiCombobox
                  platformIds={RULE_PLATFORMS}
                  values={rulePlatforms}
                  onChange={setRulePlatforms}
                  ariaLabel={t('Applies to platforms', '适用平台')}
                />
              </label>
            </div>
          </Drawer>
        )}

        {drawer?.kind === 'fact' && (
          <Drawer
            title={
              drawer.editingId
                ? t('Edit product fact', '编辑产品事实')
                : t('Add product fact', '添加产品事实')
            }
            close={() => setDrawer(null)}
            actions={
              <>
                {drawer.editingId && (
                  <button
                    type="button"
                    className="ghost"
                    onClick={() =>
                      run(() =>
                        persist(
                          { ...pb, facts: pb.facts.filter((x) => x.id !== drawer.editingId) },
                          t('Product fact deleted', '已删除产品事实')
                        )
                      )
                    }
                  >
                    <Trash2 />
                    {t('Delete', '删除')}
                  </button>
                )}
                <button
                  type="button"
                  className="primary"
                  disabled={!factLabel.trim() || !factValue.trim()}
                  onClick={() =>
                    run(() => {
                      const nextFact: Fact = {
                        id: drawer.editingId || crypto.randomUUID().slice(0, 8),
                        label: factLabel.trim(),
                        value: factValue.trim(),
                        verifiedAt: new Date().toISOString().slice(0, 10)
                      }
                      const nextFacts = drawer.editingId
                        ? pb.facts.map((f) => (f.id === drawer.editingId ? nextFact : f))
                        : [...pb.facts, nextFact]
                      return persist(
                        { ...pb, facts: nextFacts },
                        t('Product fact saved', '产品事实已保存')
                      )
                    })
                  }
                >
                  <Check />
                  {t('Save fact', '保存事实')}
                </button>
              </>
            }
          >
            <div className="form">
              <label>
                {t('Attribute', '属性名称')}
                <input
                  value={factLabel}
                  placeholder={t('e.g. Warranty, Capacity, Pricing', '如：质保政策、容量、售价')}
                  onChange={(e) => setFactLabel(e.target.value)}
                />
              </label>
              <label>
                {t('Verified fact', '准确内容')}
                <textarea
                  rows={4}
                  value={factValue}
                  placeholder={t('Verified specs or policy…', '输入经核实的准确参数或政策…')}
                  onChange={(e) => setFactValue(e.target.value)}
                />
              </label>
            </div>
          </Drawer>
        )}

        {drawer?.kind === 'faq' && (
          <Drawer
            title={
              drawer.editingId
                ? t('Edit FAQ snippet', '编辑 FAQ 片段')
                : t('Add FAQ snippet', '添加 FAQ 片段')
            }
            close={() => setDrawer(null)}
            actions={
              <>
                {drawer.editingId && (
                  <button
                    type="button"
                    className="ghost"
                    onClick={() =>
                      run(() =>
                        persist(
                          { ...pb, faqs: pb.faqs.filter((x) => x.id !== drawer.editingId) },
                          t('FAQ deleted', '已删除 FAQ')
                        )
                      )
                    }
                  >
                    <Trash2 />
                    {t('Delete', '删除')}
                  </button>
                )}
                <button
                  type="button"
                  className="primary"
                  disabled={!faqTitle.trim() || !faqAnswer.trim()}
                  onClick={() =>
                    run(() => {
                      const prev = pb.faqs.find((f) => f.id === drawer.editingId)
                      const nextFaq: Faq = {
                        id: drawer.editingId || crypto.randomUUID().slice(0, 8),
                        title: faqTitle.trim(),
                        keywords: faqKeywords
                          .split(/[,，]/)
                          .map((s) => s.trim())
                          .filter(Boolean),
                        answer: faqAnswer.trim(),
                        usedCount: prev?.usedCount ?? 0
                      }
                      const nextFaqs = drawer.editingId
                        ? pb.faqs.map((f) => (f.id === drawer.editingId ? nextFaq : f))
                        : [...pb.faqs, nextFaq]
                      return persist({ ...pb, faqs: nextFaqs }, t('FAQ snippet saved', 'FAQ 片段已保存'))
                    })
                  }
                >
                  <Check />
                  {t('Save FAQ', '保存 FAQ')}
                </button>
              </>
            }
          >
            <div className="form">
              <label>
                {t('FAQ title', 'FAQ 标题')}
                <input
                  value={faqTitle}
                  placeholder={t('e.g. 30-Day Seal Replacement', '如：30 天漏液换新政策')}
                  onChange={(e) => setFaqTitle(e.target.value)}
                />
              </label>
              <label>
                {t('Trigger keywords (comma-separated)', '触发关键词（逗号分隔）')}
                <input
                  value={faqKeywords}
                  placeholder={t('leak, warranty, replacement', '漏液, 换货, 质保')}
                  onChange={(e) => setFaqKeywords(e.target.value)}
                />
              </label>
              <label>
                {t('Approved reply snippet', '经审核的标准回答')}
                <textarea
                  rows={4}
                  value={faqAnswer}
                  placeholder={t('Exact policy or response guidance…', '填写准确政策或回复要点…')}
                  onChange={(e) => setFaqAnswer(e.target.value)}
                />
              </label>
            </div>
          </Drawer>
        )}

        {drawer?.kind === 'lint' && (
          <Drawer
            title={t('Test copy against compliance rules', '测试文案合规性')}
            close={() => setDrawer(null)}
            actions={
              <button
                type="button"
                className="primary"
                disabled={!lintText.trim()}
                onClick={() =>
                  run(async () => {
                    const res = await call('playbook.lint', {
                      brand: brand(),
                      platform: lintPlatform,
                      title: 'Test',
                      body: lintText
                    })
                    setLintResult(res)
                  })
                }
              >
                <Shield />
                {t('Run check', '运行检测')}
              </button>
            }
          >
            <div className="form">
              <label>
                {t('Platform', '目标平台')}
                <PlatformCombobox
                  platformIds={RULE_PLATFORMS}
                  value={lintPlatform}
                  onChange={setLintPlatform}
                  ariaLabel={t('Platform', '目标平台')}
                />
              </label>
              <label>
                {t('Sample copy', '测试文案')}
                <textarea
                  rows={5}
                  value={lintText}
                  placeholder={t('Paste copy to check against saved rules…', '粘贴待检文案…')}
                  onChange={(e) => setLintText(e.target.value)}
                />
              </label>
              {lintResult && (
                <div className={'opsLintBar ' + (lintResult.passed ? 'ok' : 'danger')}>
                  {lintResult.passed
                    ? t('Passed all blocking rules.', '已通过所有阻断级合规规则。')
                    : lintResult.issues.map((i) => i.message).join(' · ')}
                </div>
              )}
            </div>
          </Drawer>
        )}
      </div>
    </section>
  )
}
