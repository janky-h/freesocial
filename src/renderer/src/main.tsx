import { checkBrowser, browserLabel } from './browser'
import { ConfirmDialog } from './ConfirmDialog'
import { Drawer } from './Drawer'
import { Inbox, ScheduleView } from './Social'
import { Posts } from './Posts'
import { Trends } from './Trends'
import { AppSettings, useAppearance } from './AppSettings'
import { Dashboard } from './Dashboard'
import { ContentLibrary } from './Content'
import { Analytics } from './Analytics'
import { BrandPlaybook } from './BrandPlaybook'
import { Playbooks } from './Playbooks'
import { PublishQueue, PrepareModal } from './Queue'
import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  BarChart3,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  FileText,
  Home,
  Layers,
  MessageSquare,
  Newspaper,
  PanelLeft,
  Plus,
  Send,
  Settings,
  TrendingUp,
  Users,
  X,
  Zap
} from 'lucide-react'
import {
  state,
  t,
  init,
  openQueueComposer,
  exportDraft,
  go,
  run,
  refresh,
  locale,
  changeBrand,
  pushConfirm,
  resolveConfirm,
  set,
  get,
  type Page
} from './state'
import { EngineSettings, Browser } from './Setup'
import { Accounts } from './Accounts'
import { DS } from './Identity'
import appLogo from './freesocial-logo.png'
import './style.css'
import './drawer.css'
import './confirmDialog.css'
import './trends.css'
import type { Event } from '../../shared/types'

function handleEvent(e: Event) {
  if (e.type === 'confirm') {
    pushConfirm(e.id, e.prompt)
    return
  }
  if (e.type === 'jobs') {
    set({ activeJobs: e.jobs })
    return
  }
  if (e.type === 'changed') {
    if (get().data?.active) void refresh().catch(() => {})
    return
  }
  if (e.type !== 'menu' || !get().data) return
  const sheet = document.querySelector('dialog[open]')
  if (sheet && e.command !== 'close') return
  switch (e.command) {
    case 'new':
      return openQueueComposer()
    case 'review':
      return go('queue')
    case 'export':
      return exportDraft()
    case 'settings':
      return go('settings')
    case 'locale':
      return locale()
    case 'close':
      return window.social.close()
  }
}
window.social.on(handleEvent)

function BrandMenu() {
  const { data } = state()
  const [creating, create] = useState(false),
    [open, toggle] = useState(false),
    [value, name] = useState('')
  const current = data!.brands.find((b) => b.id === data!.active)!
  return (
    <div className="brand">
      <button onClick={() => toggle(!open)}>
        <b>{current.name[0]}</b>
        <strong>{current.name}</strong>
        <ChevronDown />
      </button>
      {open && (
        <div className="pop">
          <h3>{t('Brand workspaces', '品牌工作区')}</h3>
          {data!.brands.map((b) => (
            <button
              key={b.id}
              aria-pressed={b.id === current.id}
              onClick={() => {
                toggle(false)
                changeBrand(b.id)
              }}
            >
              {b.name}
            </button>
          ))}
          <button
            onClick={() => {
              toggle(false)
              name('')
              create(true)
            }}
          >
            <Plus />
            {t('New workspace', '新建工作区')}
          </button>
        </div>
      )}
      {creating && (
        <Drawer
          title={t('New workspace', '新建工作区')}
          close={() => create(false)}
          actions={
            <button className="primary" form="brandForm" disabled={!value.trim()}>
              <Plus />
              {t('Create workspace', '创建工作区')}
            </button>
          }
        >
          <form
            className="form"
            id="brandForm"
            onSubmit={async (e) => {
              e.preventDefault()
              if (value.trim()) {
                await changeBrand('', value)
                if (!get().error) create(false)
              }
            }}
          >
            <label>
              {t('Workspace name', '工作区名称')}
              <input required maxLength={80} value={value} onChange={(e) => name(e.target.value)} />
            </label>
          </form>
        </Drawer>
      )}
    </div>
  )
}

function App() {
  const { data, page, busy, error, notice, browser, activeJobs, confirmQueue, queueDraft } = state()
  const activeConfirm = confirmQueue[0]
  const [hidden, hide] = useState(false)
  const appearance = useAppearance()

  useEffect(() => {
    document.documentElement.lang = data?.locale || 'en'
  }, [data?.locale])

  if (!data?.active)
    return (
      <div className="empty">
        <div className="logo" style={{ justifyContent: 'center' }}>
          <img className="logoMark" src={appLogo} alt="" />
          <h2>FreeSocial</h2>
        </div>
        <p>{notice || '…'}</p>
        {error && <button onClick={() => run(init)}>Retry</button>}
      </div>
    )
  const pages: Record<Page, [string, typeof Home | typeof DS]> = {
    dashboard: [t('Dashboard', '控制台'), Home],
    content: [t('Content', '内容库'), FileText],
    queue: [t('Publish Queue', '发布队列'), Send],
    schedule: [t('Schedule', '调度计划'), CalendarDays],
    posts: [t('Posts', '已发布内容'), Newspaper],
    analytics: [t('Analytics & Benchmarks', '数据与对标'), BarChart3],
    trends: [t('Trends', '趋势监测'), TrendingUp],
    inbox: [t('Comments Inbox', '评论收件箱'), MessageSquare],
    playbook: [t('Brand Playbook', '品牌大脑'), BookOpen],
    playbooks: [t('Playbooks', '自动化剧本'), Zap],
    accounts: [t('Accounts', '账号管理'), Users],
    engines: [t('Agents & models', '智能体与模型'), Layers],
    browser: [t('DSphere Browser', 'DSphere 浏览器'), DS],
    settings: [t('Settings', '设置'), Settings]
  }
  const tab = (key: Page) => {
    const [name, Icon] = pages[key]
    return (
      <button key={key} aria-pressed={page === key} onClick={() => go(key)}>
        <Icon />
        <span>{name}</span>
      </button>
    )
  }
  const current = pages[page][0]
  const browserOnline = !!browser?.instances.length
  return (
    <div className={'window' + (hidden ? ' narrow' : '')} aria-busy={busy}>
      {!hidden && (
        <aside className="sidebar" inert={busy}>
          <div className="sidebarTop">
            <div className="logo">
              <img className="logoMark" src={appLogo} alt="" />
              FreeSocial
            </div>
            <button
              className="iconBtn"
              aria-label={t('Toggle sidebar', '切换侧边栏')}
              onClick={() => hide(true)}
            >
              <PanelLeft />
            </button>
          </div>
          <button className="newActionBar" onClick={() => openQueueComposer()}>
            <Plus />
            {t('Queue post', '新建发布任务')}
          </button>
          <nav>
            <small>{t('Operations', '自动化操作')}</small>
            {(['dashboard', 'content', 'queue', 'schedule'] as Page[]).map(tab)}
          </nav>
          <nav>
            <small>{t('Monitoring', '数据监测')}</small>
            {(['posts', 'analytics', 'trends', 'inbox'] as Page[]).map(tab)}
          </nav>
          <nav>
            <small>{t('Configuration', '配置')}</small>
            {(['playbook', 'playbooks', 'accounts', 'engines', 'browser', 'settings'] as Page[]).map(
              tab
            )}
          </nav>
          <div className="sidebarFoot">
            <BrandMenu />
          </div>
        </aside>
      )}
      <main inert={busy}>
        <header>
          {hidden && (
            <button
              className="iconBtn"
              aria-label={t('Toggle sidebar', '切换侧边栏')}
              onClick={() => hide(false)}
            >
              <PanelLeft />
            </button>
          )}
          <span className="crumb">{current}</span>
          <div className="push" />
          {activeJobs.length > 0 && (
            <button className="sm" onClick={() => go('queue')}>
              <span className="dot online" />
              {t(`${activeJobs.length} running`, `${activeJobs.length} 运行中`)}
            </button>
          )}
          {data.trayMode && <span className="pill muted">{t('Tray active', '托盘常驻')}</span>}
          <button className="sm" onClick={() => go('browser')}>
            <DS />
            <span className={'dot ' + (browserOnline ? 'online' : 'warn')} />
            {browserLabel(browser)}
          </button>
        </header>
        {page === 'dashboard' ? (
          <Dashboard key={data.active} />
        ) : page === 'content' ? (
          <ContentLibrary key={data.active} />
        ) : page === 'queue' ? (
          <PublishQueue key={data.active} />
        ) : page === 'schedule' ? (
          <ScheduleView />
        ) : page === 'posts' ? (
          <Posts key={data.active} />
        ) : page === 'analytics' ? (
          <Analytics key={data.active} />
        ) : page === 'trends' ? (
          <Trends key={data.active} />
        ) : page === 'inbox' ? (
          <Inbox key={data.active} />
        ) : page === 'playbook' ? (
          <BrandPlaybook key={data.active} />
        ) : page === 'playbooks' ? (
          <Playbooks key={data.active} />
        ) : page === 'accounts' ? (
          <Accounts />
        ) : page === 'engines' ? (
          <EngineSettings key={data.active} />
        ) : page === 'settings' ? (
          <AppSettings {...appearance} />
        ) : (
          <Browser />
        )}
      </main>
      {notice && (
        <div className={'toast' + (error ? ' warning' : '')} role="status">
          <CheckCircle2 />
          <span>{notice}</span>
          <button aria-label={t('Close', '关闭')} onClick={() => set({ notice: '' })}>
            <X />
          </button>
        </div>
      )}
      {queueDraft.open && (
        <PrepareModal key={queueDraft.sessionId + '|' + queueDraft.accounts.join(',')} />
      )}
      {activeConfirm && (
        <ConfirmDialog
          key={activeConfirm.id}
          {...activeConfirm.prompt}
          allowWhileBusy
          close={() => resolveConfirm(activeConfirm.id, false)}
          onConfirm={() => resolveConfirm(activeConfirm.id, true)}
        />
      )}
      {busy && (
        <div className="working">
          <button onClick={() => window.social.cancel()}>{t('Stop request', '停止请求')}</button>
        </div>
      )}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
void run(init)
void checkBrowser()
