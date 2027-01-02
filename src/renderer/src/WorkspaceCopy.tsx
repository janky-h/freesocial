import { useEffect, useState } from 'react'
import type { Output } from '../../shared/api'
import { call, run, state, t, errorMessage } from './state'
import { Drawer } from './Drawer'
import { AccountName } from './Identity'

export function WorkspaceCopy({ close }: { close: () => void }) {
  const { data, busy } = state()
  const { active: brand, accounts, locale } = data!
  const [preview, load] = useState<Output<'workspace.copyPreview'>>()
  const [archive, history] = useState<Output<'workspace.archive'>>([])
  const [result, done] = useState<string | null>(null)
  const [failed, fail] = useState(false)
  useEffect(() => {
    void Promise.all([call('workspace.copyPreview', { brand }), call('workspace.archive', { brand })])
      .then(([summary, rows]) => {
        load(summary)
        history(rows)
      })
      .catch(() => fail(true))
  }, [brand])
  return (
    <Drawer
      title={t('Workspace copy', '工作区副本')}
      close={close}
      actions={
        <>
          <button
            disabled={busy}
            onClick={() => run(async () => done(await call('workspace.restore', { brand })))}
          >
            {t('Restore a copy…', '恢复副本…')}
          </button>
          <button
            className="primary"
            disabled={busy || !preview}
            onClick={() =>
              preview &&
              run(async () => done(await call('workspace.copy', { brand, revision: preview.revision })))
            }
          >
            {t('Export copy…', '导出副本…')}
          </button>
        </>
      }
    >
      <div className="form">
        <b>{t('Current workspace', '当前工作区')}</b>
        {failed && <p role="alert">{errorMessage('storage')}</p>}
        {preview && (
          <div className="opsStack">
            {[
              [t('Accounts', '账号'), preview.counts.accounts],
              [t('Documents', '文稿'), preview.counts.documents],
              [t('Campaigns', '企划'), preview.counts.campaigns],
              [t('Media', '媒体'), preview.assets],
              [t('Post readings', '作品采集记录'), preview.counts.history],
              [t('Data size', '数据大小'), preview.bytes.toLocaleString(locale) + ' B']
            ].map(([label, value]) => (
              <div className="row" key={label}>
                <span className="push">{label}</span>
                <b>{value}</b>
              </div>
            ))}
          </div>
        )}
        <p>
          {t(
            'This unencrypted copy includes personal content. Store it privately. Connections, credentials, jobs and approvals are excluded.',
            '此副本未经加密，包含个人内容，请妥善保管。不含连接、凭据、任务与授权。'
          )}
        </p>
        <small>
          {t(
            'For restore, select the folder containing manifest.json. FreeSocial creates a separate profile inside that folder and leaves this workspace unchanged. Launch FreeSocial with --user-data-dir pointing to the new profile.',
            '恢复时选择包含 manifest.json 的文件夹。将在其中创建独立配置目录，当前工作区保持不变。使用 --user-data-dir 指向新目录启动应用。'
          )}
        </small>
        {result && (
          <code role="status" style={{ overflowWrap: 'anywhere' }}>
            {result}
          </code>
        )}
        {!!archive.length && (
          <details>
            <summary>
              {t('Restored history · latest 100, read-only', '恢复的历史数据 · 最近 100 条，只读')}
            </summary>
            {archive.map((row, i) => {
              const a = accounts.find((a) => a.id === row.account)
              return (
                <div key={i} className="opsStack">
                  {a && <AccountName account={a} />}
                  <small>
                    {new Date(row.at).toLocaleString(locale)} · {row.url}
                  </small>
                  <code style={{ overflowWrap: 'anywhere' }}>{row.metrics}</code>
                </div>
              )
            })}
          </details>
        )}
      </div>
    </Drawer>
  )
}
