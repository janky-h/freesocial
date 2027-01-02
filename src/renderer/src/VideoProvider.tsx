import { useState, useEffect } from 'react'
import { KeyRound, Copy } from 'lucide-react'
import type { Output } from '../../shared/api'
import { seedanceRegions, type VideoRegion } from '../../shared/video'
import { brand, call, notify, run, state, t } from './state'
import { Model } from './Identity'
import { Drawer } from './Drawer'

type Config = Output<'video.settings'>
export function VideoProviders() {
  const active = state((s) => s.data?.active)
  return (
    <section className="view">
      <div className="viewInner">
        <div className="heading">
          <h1>{t('Video models', '视频模型')}</h1>
        </div>
        <div className="listCard">
          <div className="listItem">
            <VideoConnection key={active} />
          </div>
        </div>
      </div>
    </section>
  )
}
export function VideoConnection({ onLoad }: { onLoad?: (config: Config) => void }) {
  const [config, show] = useState<Config>()
  const [open, edit] = useState(false)
  const [failed, fail] = useState(false)
  function load() {
    const active = brand()
    void call('video.settings', { brand: active })
      .then((result) => {
        if (active !== brand()) return
        show(result)
        onLoad?.(result)
        fail(false)
      })
      .catch(() => fail(true))
  }
  useEffect(load, [])
  if (failed) return <button onClick={load}>{t('Retry video settings', '重新加载视频设置')}</button>
  if (!config) return <small>{t('Loading…', '加载中…')}</small>
  return (
    <>
      {onLoad ? (
        <strong>{t('Generation key', '生成密钥')}</strong>
      ) : (
        <>
          <Model provider="seedance" model="Seedance 2.0" />
          <Model provider="seedream" model="Seedream 4.5" />
        </>
      )}
      <small>
        {config.configured ? t('Key saved', '密钥已保存') : t('No key', '未保存密钥')} ·{' '}
        {config.region === 'beijing' ? t('Beijing', '北京') : t('Singapore', '新加坡')}
      </small>
      <button className="sm" onClick={() => edit(true)}>
        <KeyRound />
        {config.configured ? t('Manage key', '管理密钥') : t('Set up key', '设置密钥')}
      </button>
      {open && (
        <KeySheet
          config={config}
          close={() => edit(false)}
          saved={(result) => {
            show(result)
            onLoad?.(result)
            edit(false)
          }}
        />
      )}
    </>
  )
}
function KeySheet({
  config,
  close,
  saved
}: {
  config: Config
  close: () => void
  saved: (c: Config) => void
}) {
  const [region, setRegion] = useState<VideoRegion>(config.region)
  const [key, setKey] = useState('')
  const [removing, remove] = useState(false)
  const target = seedanceRegions[region]
  function save(value: string | null) {
    void run(async () => {
      const result = await call('video.key', {
        brand: brand(),
        region: value ? region : config.region,
        revision: config.revision,
        key: value
      })
      setKey('')
      saved(result)
      if (result.cleanupPending)
        notify(t('The old encrypted key file could not be removed.', '旧密钥加密文件未能删除。'), true)
      else
        notify(
          value
            ? t('Key saved locally. Access has not been tested.', '已在本地保存密钥，尚未验证访问权限。')
            : t('Key removed', '密钥已删除')
        )
    })
  }
  return (
    <Drawer
      title={t('Image and video generation key', '图片与视频生成密钥')}
      close={close}
      actions={
        removing ? (
          <button onClick={() => save(null)}>{t('Confirm removal', '确认删除')}</button>
        ) : (
          <>
            {config.configured && (
              <button onClick={() => remove(true)}>{t('Remove key', '删除密钥')}</button>
            )}
            <button className="primary" disabled={!key.trim()} onClick={() => save(key)}>
              {config.configured ? t('Replace key', '更换密钥') : t('Save key', '保存密钥')}
            </button>
          </>
        )
      }
    >
      <Model provider="seedance" model="Seedance 2.0" />
      <Model provider="seedream" model="Seedream 4.5" />
      {removing ? (
        <p>
          {t(
            'Remove the saved key for this workspace? Remote jobs can continue and incur charges.',
            '删除此工作区的密钥？远程任务仍可能继续运行并计费。'
          )}
        </p>
      ) : (
        <div className="form">
          <label>
            {t('API region', '接口区域')}
            <select
              value={region}
              onChange={(e) => {
                setRegion(e.target.value as VideoRegion)
                setKey('')
              }}
            >
              <option value="beijing">{t('Beijing · China', '中国 · 北京')}</option>
              <option value="singapore">{t('Singapore · International', '国际 · 新加坡')}</option>
            </select>
          </label>
          <small>{target.host}</small>
          <Model provider="seedance" model={target.model} />
          <Model provider="seedream" model={target.imageModel} />
          <div className="urlRow">
            <span>{target.portal}</span>
            <button
              className="sm"
              onClick={() =>
                run(async () => {
                  await navigator.clipboard.writeText(target.portal)
                  notify(t('URL copied', '已复制网址'))
                })
              }
            >
              <Copy />
              {t('Copy key portal', '复制密钥入口')}
            </button>
          </div>
          <label>
            {t('API key', 'API 密钥')}
            <input
              type="password"
              autoComplete="off"
              spellCheck={false}
              maxLength={4096}
              value={key}
              onChange={(e) => setKey(e.target.value)}
            />
          </label>
          <small>
            {t(
              'Encrypted on this device for this workspace and region. Saving makes no request. Both models use this key. Enable access to each model you need. Each image or take requires approval and may incur charges.',
              '密钥仅为此工作区和区域在本机加密保存。保存时不发起请求。两个模型共用此密钥，需分别开通所需模型的权限。每张图片或片段需单独批准，可能产生费用。'
            )}
          </small>
          {config.configured && region !== config.region && (
            <small>
              {t(
                'Use a new key. Switch back with the original regional key to check earlier jobs.',
                '请填写新密钥。查询原任务需切回原区域并重新填写对应密钥。'
              )}
            </small>
          )}
        </div>
      )}
    </Drawer>
  )
}
