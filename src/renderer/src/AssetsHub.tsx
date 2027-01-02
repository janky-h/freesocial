import { useEffect, useState } from 'react'
import { Check, Image as ImageIcon, Pencil, Plus, ShieldCheck, Trash2, Video } from 'lucide-react'
import type { Output } from '../../shared/api'
import { Drawer } from './Drawer'
import { AccountName } from './Identity'
import { brand, call, notify, refresh, run, state, t } from './state'
import './operations.css'

type AssetItem = Output<'assets.list'>[number]

export function AssetsHub() {
  const { data, socialTick } = state()
  const [items, setItems] = useState<AssetItem[]>([])
  const [selectedId, setSelectedId] = useState('')
  const [drawer, setDrawer] = useState<null | 'meta' | 'weixin' | 'xhs'>(null)
  const [pkgTitle, setPkgTitle] = useState('')
  const [pkgBody, setPkgBody] = useState('')
  const [weixinHtml, setWeixinHtml] = useState('')
  const [xhsSlides, setXhsSlides] = useState<Output<'assets.packageCarousel'>['slides']>([])
  const [rightsInput, setRightsInput] = useState('')
  const [tagsInput, setTagsInput] = useState('')

  async function reload() {
    const active = brand()
    const list = await call('assets.list', { brand: active })
    if (brand() !== active) return
    setItems(list)
    if (list.length && !list.some((x) => x.id === selectedId)) {
      setSelectedId(list[0].id)
    }
  }

  useEffect(() => {
    void reload().catch(() => {})
  }, [data?.active, socialTick])

  const selected = items.find((i) => i.id === selectedId) ?? null

  function openMetaDrawer(item: AssetItem) {
    setRightsInput(item.rights)
    setTagsInput(item.tags.join(', '))
    setDrawer('meta')
  }

  return (
    <div className="opsStack" style={{ gap: 14 }}>
      <div className="opsCardHead">
        <div>
          <h2>{t('Workspace Asset Hub & Native Packagers', '工作区素材库与平台原生封装')}</h2>
          <small>
            {t(
              'Immutable local originals in SQLite · Assets referenced by active drafts or campaigns cannot be deleted',
              '原件不可变保存在本地 SQLite · 被草稿或企划引用的素材自动锁定防误删'
            )}
          </small>
        </div>
        <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
          <button
            type="button"
            className="sm"
            onClick={() => {
              setPkgTitle('')
              setPkgBody('')
              setDrawer('xhs')
            }}
          >
            <AccountName platform="xiaohongshu" />
            <span>{t('3:4 Carousel', '3:4 轮播')}</span>
          </button>
          <button
            type="button"
            className="sm"
            onClick={() => {
              setPkgTitle('')
              setPkgBody('')
              setDrawer('weixin')
            }}
          >
            <AccountName platform="weixin-official" />
            <span>{t('Editorial HTML', '文章排版')}</span>
          </button>
          <button
            type="button"
            className="primary sm"
            onClick={() =>
              run(async () => {
                const imported = await call('media.import', { brand: brand() })
                if (imported) {
                  await refresh()
                  await reload()
                  notify(t('Asset imported locally', '素材已导入本地素材库'))
                }
              })
            }
          >
            <Plus />
            {t('Import media', '导入素材')}
          </button>
        </div>
      </div>

      <div className="opsMainSide">
        <article className="opsCard">
          <div className="opsCardHead">
            <h3>
              {t('Library', '素材库')} ({items.length})
            </h3>
            {selected && (
              <div className="row" style={{ gap: 6 }}>
                <button type="button" className="sm" onClick={() => openMetaDrawer(selected)}>
                  <Pencil />
                  {t('Edit metadata', '编辑信息')}
                </button>
                <button
                  type="button"
                  className="sm ghost"
                  disabled={selected.usageCount > 0}
                  title={
                    selected.usageCount > 0
                      ? t('Referenced by active work', '正被草稿或企划引用，无法删除')
                      : t('Delete unused asset', '删除未使用素材')
                  }
                  onClick={() =>
                    run(async () => {
                      await call('assets.delete', { brand: brand(), id: selected.id })
                      await refresh()
                      await reload()
                      notify(t('Asset deleted', '素材已删除'))
                    })
                  }
                >
                  <Trash2 />
                  {selected.usageCount > 0
                    ? t(`Locked (${selected.usageCount})`, `已引用 (${selected.usageCount})`)
                    : t('Delete', '删除')}
                </button>
              </div>
            )}
          </div>

          {items.length > 0 ? (
            <div className="opsAssetGrid">
              {items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="opsAssetCard"
                  aria-pressed={item.id === selectedId}
                  onClick={() => setSelectedId(item.id)}
                >
                  <div className="opsAssetVisual">
                    {item.mime.startsWith('video/') ? <Video /> : <ImageIcon />}
                    <span>{item.aspectRatio || item.mime.split('/')[1]?.toUpperCase()}</span>
                  </div>
                  <div className="opsAssetBody">
                    <span className="opsAssetName" title={item.name}>
                      {item.name}
                    </span>
                    <div className="row" style={{ justifyContent: 'space-between' }}>
                      <small>{Math.max(1, Math.round(item.size / 1024))} KiB</small>
                      <span className={'opsPill ' + (item.usageCount > 0 ? 'ok' : '')}>
                        {item.usageCount > 0
                          ? t(`Used ×${item.usageCount}`, `引用 ×${item.usageCount}`)
                          : t('Unused', '未引用')}
                      </span>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          ) : (
            <small>
              {t(
                'Import images or videos, or open the Xiaohongshu / Weixin Official Accounts packagers above.',
                '导入本地图片或视频，或点击上方按钮打开小红书 / 微信公众号原生封装抽屉。'
              )}
            </small>
          )}

          {selected && (
            <div
              className="opsStack"
              style={{ borderTop: '0.5px solid var(--dsw-alias-border-l2)', paddingTop: 10 }}
            >
              <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
                <small>
                  <b>{selected.name}</b> · {selected.mime}
                </small>
                {selected.rights && <small>{selected.rights}</small>}
              </div>
              {selected.tags.length > 0 && (
                <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                  {selected.tags.map((tag) => (
                    <span key={tag} className="opsPill">
                      {tag}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
        </article>

        <article className="opsCard">
          <div className="opsCardHead">
            <h3>{t('9:16 Safe-Zone Inspector', '9:16 安全区检查')}</h3>
            <div className="row" style={{ gap: 6 }}>
              <AccountName platform="douyin" />
              <AccountName platform="tiktok" />
            </div>
          </div>

          <div
            className="opsSafePhone"
            role="img"
            aria-label={t('Douyin and TikTok 9:16 safe-zone overlay', '抖音与 TikTok 9:16 安全区预览')}
          >
            <div className="opsSafeTop">{t('Top Nav Occlusion', '顶部导航遮挡区')}</div>
            <div className="opsSafeCenter">
              <div style={{ fontSize: 10, fontWeight: 700, color: '#86efac' }}>
                {t('SAFE TITLE ZONE', '安全标题区')}
              </div>
              <div style={{ fontSize: 13, fontWeight: 700, marginTop: 4 }}>
                {selected?.name || t('Selected vertical video', '已选竖屏视频')}
              </div>
            </div>
            <div className="opsSafeRight">
              <span>♥</span>
              <span>💬</span>
              <span>★</span>
              <span>↗</span>
            </div>
            <div className="opsSafeBottom">
              <strong>@account</strong>
              <div>{t('Bottom caption & audio bar safe margin', '底部文案与音乐栏遮挡区域')}</div>
            </div>
          </div>
          <div
            className={
              'opsLintBar ' + (!selected || selected.size <= 48 * 1024 * 1024 ? 'ok' : 'danger')
            }
          >
            <ShieldCheck />
            <span>
              {selected
                ? `${selected.mime} · ${(selected.size / (1024 * 1024)).toFixed(2)} / 48 MiB`
                : t('Select a video asset to validate upload limits', '选择视频素材以检查上传限制')}
            </span>
          </div>

          {weixinHtml && (
            <div className="opsStack">
              <AccountName platform="weixin-official" />
              <pre className="opsPre">{weixinHtml}</pre>
            </div>
          )}
          {xhsSlides.length > 0 && (
            <div className="opsStack">
              <AccountName platform="xiaohongshu" />
              {xhsSlides.map((s) => (
                <div key={s.index} className="opsRowCard">
                  <span className="opsPill info">
                    {s.index}/{xhsSlides.length} · {s.role}
                  </span>
                  <div className="opsRowBody">
                    <b>{s.heading}</b>
                    <small>{s.copy}</small>
                  </div>
                </div>
              ))}
            </div>
          )}
        </article>
      </div>

      {/* Right-side Drawers for metadata editing and native packagers */}
      {drawer === 'meta' && selected && (
        <Drawer
          title={t('Edit asset metadata', '编辑素材信息')}
          close={() => setDrawer(null)}
          actions={
            <button
              type="button"
              className="primary"
              onClick={() =>
                run(async () => {
                  await call('assets.updateMeta', {
                    brand: brand(),
                    id: selected.id,
                    tags: tagsInput
                      .split(/[,，]/)
                      .map((s) => s.trim())
                      .filter(Boolean),
                    rights: rightsInput
                  })
                  setDrawer(null)
                  await reload()
                  notify(t('Asset metadata saved', '素材信息已保存'))
                })
              }
            >
              <Check />
              {t('Save metadata', '保存信息')}
            </button>
          }
        >
          <div className="form">
            <small>
              <b>{selected.name}</b> · {selected.mime}
            </small>
            <label>
              {t('Tags (comma-separated)', '标签（逗号分隔）')}
              <input
                value={tagsInput}
                placeholder={t('cover, product, q1', '封面, 产品, Q1')}
                onChange={(e) => setTagsInput(e.target.value)}
              />
            </label>
            <label>
              {t('Rights / usage note', '版权与使用说明')}
              <textarea
                rows={3}
                value={rightsInput}
                placeholder={t('Owned studio shoot / license details…', '原创拍摄或授权范围说明…')}
                onChange={(e) => setRightsInput(e.target.value)}
              />
            </label>
          </div>
        </Drawer>
      )}

      {(drawer === 'weixin' || drawer === 'xhs') && (
        <Drawer
          title={
            drawer === 'weixin'
              ? t('Weixin Official Accounts · Editorial Packager', '微信公众号 · 文章排版与封面生成')
              : t('Xiaohongshu · 3:4 Carousel Packager', '小红书 · 3:4 轮播卡片生成')
          }
          size="wide"
          close={() => setDrawer(null)}
          actions={
            <button
              type="button"
              className="primary"
              disabled={!pkgTitle.trim() || !pkgBody.trim()}
              onClick={() =>
                run(async () => {
                  if (drawer === 'weixin') {
                    const res = await call('assets.packageWeixin', {
                      brand: brand(),
                      title: pkgTitle.trim(),
                      body: pkgBody.trim(),
                      createCover: true,
                      parentAssetId: selected?.id
                    })
                    setWeixinHtml(res.html)
                    setDrawer(null)
                    await refresh()
                    await reload()
                    notify(
                      t(
                        'Weixin white-theme HTML & cover saved locally (never publishes).',
                        '已本地生成微信公众号白底排版与封面（不触发发布）。'
                      )
                    )
                  } else {
                    const res = await call('assets.packageCarousel', {
                      brand: brand(),
                      title: pkgTitle.trim(),
                      body: pkgBody.trim(),
                      saveCoverAsset: true,
                      parentAssetId: selected?.id
                    })
                    setXhsSlides(res.slides)
                    setDrawer(null)
                    await refresh()
                    await reload()
                    notify(
                      t(
                        'Xiaohongshu 3:4 carousel outline & cover saved locally.',
                        '已本地生成小红书 3:4 轮播卡片方案与封面。'
                      )
                    )
                  }
                })
              }
            >
              <Check />
              {drawer === 'weixin'
                ? t('Generate HTML + White Cover', '生成排版与白底封面')
                : t('Generate 3:4 Carousel + Cover', '生成 3:4 轮播与封面')}
            </button>
          }
        >
          <div className="form">
            <div className="row">
              <AccountName platform={drawer === 'weixin' ? 'weixin-official' : 'xiaohongshu'} />
            </div>
            <label>
              {drawer === 'weixin'
                ? t('Article title (max 64 chars)', '文章标题（64 字内）')
                : t('Cover hook title (max 20 chars)', '封面标题（20 字内）')}
              <input value={pkgTitle} onChange={(e) => setPkgTitle(e.target.value)} />
            </label>
            <label>
              {t('Body / key points (exact wording preserved)', '正文或要点（严格保留原文措辞）')}
              <textarea rows={7} value={pkgBody} onChange={(e) => setPkgBody(e.target.value)} />
            </label>
          </div>
        </Drawer>
      )}
    </div>
  )
}
