import { ImageOff, LoaderCircle, Monitor } from 'lucide-react'
import type { PreviewProgress } from '../../shared/types'
import { state, t } from './state'

export function AccountPreview({
  frame,
  live,
  unavailable
}: {
  frame?: Extract<PreviewProgress, { stage: 'frame' }>
  live: boolean
  unavailable?: boolean
}) {
  const locale = state((s) => s.data!.locale)
  return (
    <div className="openingPreview">
      <div className="row">
        <Monitor aria-hidden />
        <span className="push">{t('DSphere Browser', 'DSphere 浏览器')}</span>
        {live && frame && (
          <span className="pill ok">
            <span className="dot online" />
            {t('Live', '实时')}
          </span>
        )}
        {frame && <small>{new Date(frame.at).toLocaleTimeString(locale)}</small>}
      </div>
      <div className="openingScreen">
        {frame ? (
          <img
            draggable={false}
            src={'data:image/jpeg;base64,' + frame.jpeg}
            alt={t('Selected DSphere tab', '所选 DSphere 标签页')}
          />
        ) : unavailable ? (
          <>
            <ImageOff />
            <small>{t('No preview available for this tab.', '此标签页暂无预览。')}</small>
          </>
        ) : (
          <>
            <LoaderCircle className="spin" />
            <small>
              {live
                ? t('Waiting for a verified screenshot…', '正在等待已核验的画面…')
                : t('Preview begins when the tab opens.', '标签页打开后将显示预览。')}
            </small>
          </>
        )}
      </div>
    </div>
  )
}
