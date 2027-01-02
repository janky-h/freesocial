import { WorkspaceCopy } from './WorkspaceCopy'
import { useEffect, useState } from 'react'
import { AppWindow, Languages, Monitor, Moon, Palette, Sun } from 'lucide-react'
import { call, locale, notify, refresh, run, state, t } from './state'
import './appSettings.css'

const themeKey = 'freesocial:theme'
type Theme = 'system' | 'light' | 'dark'

export function useAppearance() {
  const [theme, setTheme] = useState<Theme>(() => {
    try {
      const saved = window.localStorage.getItem(themeKey)
      if (saved === 'light' || saved === 'dark') return saved
    } catch {
      // Follow the system when local preferences are unavailable.
    }
    return 'system'
  })

  useEffect(() => {
    const media = theme === 'system' ? window.matchMedia?.('(prefers-color-scheme: dark)') : undefined
    const apply = () => {
      document.body.toggleAttribute('data-ds-dark-theme', theme === 'dark' || !!media?.matches)
    }
    apply()
    media?.addEventListener('change', apply)
    return () => media?.removeEventListener('change', apply)
  }, [theme])

  function chooseTheme(next: Theme) {
    try {
      window.localStorage.setItem(themeKey, next)
      setTheme(next)
    } catch {
      notify(t('Could not save the appearance. Try again.', '无法保存外观设置，请重试。'), true)
    }
  }
  return { theme, chooseTheme }
}

export function AppSettings({ theme, chooseTheme }: ReturnType<typeof useAppearance>) {
  const { data } = state()
  const [copy, showCopy] = useState(false)
  if (!data) return null
  const trayOn = data.trayMode
  const themes = [
    ['system', Monitor, t('System', '跟随系统')],
    ['light', Sun, t('Light', '浅色')],
    ['dark', Moon, t('Dark', '深色')]
  ] as const

  return (
    <section className="view appSettings">
      <div className="viewInner">
        <div className="heading">
          <div>
            <h1>{t('Settings', '设置')}</h1>
            <small>
              {t('Applies to all workspaces on this computer.', '设置适用于本机上的所有工作区。')}
            </small>
          </div>
        </div>
        <section className="card" aria-labelledby="generalTitle">
          <h2 id="generalTitle">{t('General', '通用')}</h2>
          <div className="preferenceRow">
            <Languages aria-hidden />
            <h3 id="languageTitle">{t('Language', '语言')}</h3>
            <div className="segmented" role="group" aria-labelledby="languageTitle">
              <button lang="en" aria-pressed={data.locale === 'en'} onClick={() => locale('en')}>
                English
              </button>
              <button
                lang="zh-CN"
                aria-pressed={data.locale === 'zh-CN'}
                onClick={() => locale('zh-CN')}
              >
                简体中文
              </button>
            </div>
          </div>
          <div className="preferenceRow">
            <Palette aria-hidden />
            <h3 id="appearanceTitle">{t('Appearance', '外观')}</h3>
            <div className="segmented" role="group" aria-labelledby="appearanceTitle">
              {themes.map(([value, Icon, label]) => (
                <button key={value} aria-pressed={theme === value} onClick={() => chooseTheme(value)}>
                  <Icon aria-hidden />
                  {label}
                </button>
              ))}
            </div>
          </div>
        </section>
        <section className="card" aria-labelledby="backgroundTitle">
          <h2 id="backgroundTitle">{t('Background', '后台运行')}</h2>
          <div className="preferenceRow">
            <AppWindow aria-hidden />
            <div>
              <h3 id="trayTitle">{t('Background System Tray Mode', '系统托盘后台运行模式')}</h3>
              <small id="trayHint">
                {t(
                  'Keep FreeSocial in the system tray when you close the window so scheduled posts, monitors and account syncs can continue.',
                  '关闭窗口后，FreeSocial 将常驻系统托盘，继续执行定时发布、自动监测和账号同步。'
                )}
              </small>
            </div>
            <button
              className="switchControl"
              role="switch"
              aria-checked={trayOn}
              aria-labelledby="trayTitle"
              aria-describedby="trayHint"
              onClick={() =>
                run(async () => {
                  await call('workspace.tray', { enabled: !trayOn })
                  await refresh()
                })
              }
            >
              <span>{trayOn ? t('On', '已开启') : t('Off', '已关闭')}</span>
              <span aria-hidden className={'switchTrack' + (trayOn ? ' on' : '')}>
                <span className="switchThumb" />
              </span>
            </button>
          </div>
        </section>
        <section className="card">
          <h2>{t('Workspace data', '工作区数据')}</h2>
          <div className="preferenceRow">
            <AppWindow />
            <h3>{t('Portable workspace copy', '便携工作区副本')}</h3>
            <button onClick={() => showCopy(true)}>{t('Export or restore…', '导出或恢复…')}</button>
          </div>
        </section>
        {copy && <WorkspaceCopy key={data.active} close={() => showCopy(false)} />}
      </div>
    </section>
  )
}
