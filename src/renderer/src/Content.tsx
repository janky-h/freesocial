import { useEffect, useMemo, useState } from 'react'
import {
  Download,
  FilePlus2,
  FileText,
  FolderPlus,
  Image,
  RefreshCw,
  Search,
  Send,
  X
} from 'lucide-react'
import type { Output } from '../../shared/api'
import { Drawer } from './Drawer'
import { MarkdownView } from './MarkdownView'
import { brand, call, notify, openQueueComposer, refresh, run, state, t } from './state'

type Library = Output<'content.list'>
type Doc = Output<'content.read'>

export function ContentLibrary() {
  const { data, socialTick } = state()
  const [library, setLibrary] = useState<Library>({ sources: [], items: [] })
  const [query, setQuery] = useState('')
  const [sourceFilter, setSourceFilter] = useState('')
  const [viewingPath, setViewingPath] = useState<string | null>(null)
  const [doc, setDoc] = useState<Doc | null>(null)
  const [loadingDoc, setLoadingDoc] = useState(false)

  async function reloadList() {
    const active = brand()
    const res = await call('content.list', { brand: active })
    if (brand() !== active) return
    setLibrary(res)
    if (viewingPath && !res.items.some((x) => x.path === viewingPath && !x.missing)) {
      setViewingPath(null)
    }
  }

  useEffect(() => {
    void reloadList().catch(() =>
      notify(t('Failed to load Markdown library', '加载 Markdown 内容库失败'), true)
    )
  }, [data?.active, socialTick])

  useEffect(() => {
    if (!viewingPath) {
      setDoc(null)
      return
    }
    const item = library.items.find((x) => x.path === viewingPath)
    if (item?.missing) {
      setDoc(null)
      return
    }
    let active = true
    setLoadingDoc(true)
    call('content.read', { brand: brand(), path: viewingPath })
      .then((res) => {
        if (active) setDoc(res)
      })
      .catch(() => {
        if (active) setDoc(null)
      })
      .finally(() => {
        if (active) setLoadingDoc(false)
      })
    return () => {
      active = false
    }
  }, [viewingPath, library.items])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return library.items.filter((item) => {
      if (sourceFilter && item.sourceId !== sourceFilter) return false
      if (!q) return true
      return [item.title, item.fileName, item.relativePath, item.sourceName, item.excerpt, ...item.tags]
        .join(' ')
        .toLowerCase()
        .includes(q)
    })
  }, [library.items, query, sourceFilter])

  async function linkFolder() {
    await run(async () => {
      const res = await call('content.addFolder', { brand: brand() })
      if (!res) return
      await reloadList()
      notify(t('Linked folder · ', '已关联目录 · ') + res.name)
    })
  }

  async function addFiles() {
    await run(async () => {
      const res = await call('content.addFiles', { brand: brand() })
      if (!res.length) return
      await reloadList()
      notify(t(`Added ${res.length} Markdown file(s)`, `已添加 ${res.length} 个 Markdown 文档`))
    })
  }

  async function unlinkSource(sourceId: string) {
    await run(async () => {
      await call('content.removeSource', { brand: brand(), id: sourceId })
      if (sourceFilter === sourceId) setSourceFilter('')
      await reloadList()
      notify(
        t(
          'Source removed from FreeSocial (files on disk untouched)',
          '已从 FreeSocial 移除来源（不会删除本机文件）'
        )
      )
    })
  }

  async function exportMarkdown(path: string) {
    await run(async () => {
      const staged = await call('content.export', { brand: brand(), path })
      await refresh()
      const exported = await call('export.prepare', {
        brand: brand(),
        id: staged.id,
        revision: staged.revision
      })
      if (exported) notify(t('Exported package · ', '已导出内容包 · ') + exported.name)
    })
  }

  const localeStr = data?.locale || 'en'
  const viewingItem = viewingPath ? library.items.find((x) => x.path === viewingPath) || null : null

  return (
    <section className="view">
      <div className="viewInner">
        <div className="heading">
          <div>
            <h1>{t('Content', '内容库')}</h1>
            <small>
              {library.items.length}{' '}
              {t(
                'Markdown files · Click any row to preview · Linked agent adapts content when publishing',
                '个 Markdown 文档 · 点击任意行预览渲染效果 · 发布时由已绑定智能体自动适配各平台'
              )}
            </small>
          </div>
          <button className="sm" onClick={() => void reloadList()}>
            <RefreshCw />
            {t('Refresh', '刷新')}
          </button>
          <button onClick={addFiles}>
            <FilePlus2 />
            {t('Add .md files', '添加 .md 文件')}
          </button>
          <button className="primary" onClick={linkFolder}>
            <FolderPlus />
            {t('Link folder', '关联文件夹')}
          </button>
        </div>

        {library.sources.length > 0 && (
          <div className="contentToolbar">
            <label className="search contentSearch">
              <Search />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('Filter Markdown files…', '搜索 Markdown 文档…')}
                aria-label={t('Filter Markdown files', '搜索 Markdown 文档')}
              />
            </label>
            <div className="sourceStrip">
              <button
                type="button"
                className="sm"
                aria-pressed={!sourceFilter}
                onClick={() => setSourceFilter('')}
              >
                {t('All', '全部')} ({library.items.length})
              </button>
              {library.sources.map((src) => (
                <span key={src.id} className="sourceTag">
                  <button
                    type="button"
                    className="sourceTagBtn"
                    aria-pressed={sourceFilter === src.id}
                    onClick={() => setSourceFilter(sourceFilter === src.id ? '' : src.id)}
                    title={src.path}
                  >
                    {src.kind === 'folder' ? <FolderPlus /> : <FileText />}
                    <span>{src.name}</span>
                  </button>
                  <button
                    type="button"
                    className="sourceTagRemove"
                    aria-label={t('Remove source ', '移除来源 ') + src.name}
                    onClick={() => void unlinkSource(src.id)}
                  >
                    <X />
                  </button>
                </span>
              ))}
            </div>
          </div>
        )}

        {library.items.length === 0 ? (
          <div className="empty">
            <FileText />
            <h2>{t('No Markdown content linked yet', '尚未关联任何 Markdown 文档')}</h2>
            <p>
              {t(
                'Link a local content folder or add individual .md files. FreeSocial reads them live from disk and lets your linked agent publish them through DSphere Browser.',
                '关联本机内容目录或添加单个 .md 文档。FreeSocial 会实时读取并渲染文档，并在发布时交由已绑定的智能体通过 DSphere 浏览器自动发布。'
              )}
            </p>
            <div className="row">
              <button onClick={addFiles}>
                <FilePlus2 />
                {t('Add .md files', '添加 .md 文件')}
              </button>
              <button className="primary" onClick={linkFolder}>
                <FolderPlus />
                {t('Link folder', '关联文件夹')}
              </button>
            </div>
          </div>
        ) : (
          <div className="tableCard contentList">
            <table>
              <thead>
                <tr>
                  <th>{t('Document', '文档')}</th>
                  <th>{t('Source', '来源')}</th>
                  <th>{t('Length & media', '字数与素材')}</th>
                  <th>{t('Updated', '修改时间')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {filtered.map((item) => (
                  <tr
                    key={item.id}
                    className={'contentTableRow' + (item.missing ? ' isMissing' : '')}
                    role={item.missing ? undefined : 'button'}
                    tabIndex={item.missing ? undefined : 0}
                    onClick={() => {
                      if (!item.missing) setViewingPath(item.path)
                    }}
                    onKeyDown={(e) => {
                      if (e.target !== e.currentTarget || item.missing) return
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        setViewingPath(item.path)
                      }
                    }}
                  >
                    <td>
                      <div className="contentDocCell">
                        <div className="row" style={{ gap: 6 }}>
                          <FileText className="contentDocIcon" aria-hidden />
                          <strong className="contentRowTitle">{item.title}</strong>
                          {item.missing && <span className="pill warn">{t('Missing', '缺失')}</span>}
                        </div>
                        <small className="contentDocSub">
                          {item.relativePath}
                          {item.tags.length > 0
                            ? ' · ' + item.tags.map((tag) => '#' + tag).join(' ')
                            : ''}
                        </small>
                      </div>
                    </td>
                    <td>
                      <span className="pill muted" title={item.sourceName}>
                        {item.sourceName}
                      </span>
                    </td>
                    <td>
                      <small style={{ whiteSpace: 'nowrap' }}>
                        {item.wordCount.toLocaleString(localeStr)} {t('words', '字')}
                        {item.imageCount > 0 ? ` · ${item.imageCount} ${t('media', '素材')}` : ''}
                      </small>
                    </td>
                    <td>
                      <small style={{ whiteSpace: 'nowrap' }}>
                        {new Date(item.modifiedAt).toLocaleDateString(localeStr)}
                      </small>
                    </td>
                    <td className="contentActionsCell">
                      <div className="row" style={{ justifyContent: 'flex-end', gap: 6 }}>
                        <button
                          type="button"
                          className="sm ghost"
                          disabled={item.missing}
                          onClick={(e) => {
                            e.stopPropagation()
                            void exportMarkdown(item.path)
                          }}
                        >
                          <Download />
                          {t('Export', '导出')}
                        </button>
                        <button
                          type="button"
                          className="sm"
                          disabled={item.missing}
                          onClick={(e) => {
                            e.stopPropagation()
                            openQueueComposer({ contentPath: item.path })
                          }}
                        >
                          <Send />
                          {t('Publish', '发布')}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {!filtered.length && (
                  <tr>
                    <td colSpan={5}>
                      <div className="comboboxEmpty">
                        <small>{t('No matching Markdown files', '没有匹配的 Markdown 文档')}</small>
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {viewingPath && (
          <Drawer
            size="wide"
            title={doc?.title || viewingItem?.title || t('Markdown preview', 'Markdown 预览')}
            close={() => setViewingPath(null)}
            actions={
              doc ? (
                <>
                  <button type="button" onClick={() => void exportMarkdown(doc.path)}>
                    <Download />
                    {t('Export package…', '导出内容包…')}
                  </button>
                  <button
                    type="button"
                    className="primary"
                    onClick={() => {
                      const path = doc.path
                      setViewingPath(null)
                      openQueueComposer({ contentPath: path })
                    }}
                  >
                    <Send />
                    {t('Publish via DSphere…', '去发布…')}
                  </button>
                </>
              ) : undefined
            }
          >
            {loadingDoc ? (
              <div className="empty">
                <small>{t('Loading Markdown…', '正在加载 Markdown…')}</small>
              </div>
            ) : doc ? (
              <div className="contentDrawerBody">
                <div className="row contentDrawerMeta">
                  <small>
                    {doc.relativePath} · {doc.wordCount.toLocaleString(localeStr)} {t('words', '字')}
                    {doc.media.length > 0 && (
                      <>
                        {' · '}
                        <Image style={{ width: 12, height: 12, verticalAlign: -1 }} /> {doc.media.length}{' '}
                        {t('local media', '个本地素材')}
                      </>
                    )}
                  </small>
                  <span className="push" />
                  <button
                    type="button"
                    className="sm ghost"
                    onClick={() => void reloadList()}
                    title={t('Reload from disk', '从磁盘重新读取')}
                  >
                    <RefreshCw />
                    {t('Reload', '重新读取')}
                  </button>
                </div>
                <MarkdownView body={doc.body} frontmatter={doc.frontmatter} images={doc.images} />
              </div>
            ) : (
              <div className="empty">
                <FileText />
                <p>
                  {t(
                    'Could not read this Markdown file from disk.',
                    '无法从本机磁盘读取此 Markdown 文件。'
                  )}
                </p>
              </div>
            )}
          </Drawer>
        )}
      </div>
    </section>
  )
}
