import electron from 'electron'
import { join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fixtureSite } from './social-fixture.mjs'
import { fixture, doc } from '../tests/support.ts'
import { detect, browserSession, closeConnector } from '../src/features/setup/connector.ts'

import { channels } from '../src/shared/channels.ts'
import { platforms } from '../src/shared/catalog.ts'
const matrix = {
  douyin: ['/video/12345', '作品描述', '发布'],
  tiktok: ['/@ferry/video/12345', 'Caption', 'Post'],
  x: ['/ferry/status/12345', 'Post text', 'Post'],
  facebook: ['/ferry/posts/12345', 'Post text', 'Post'],
  linkedin: ['/feed/update/urn:li:activity:12345', 'Post text', 'Post'],
  xiaohongshu: ['/explore/12345', '笔记正文', '发布'],
  'weixin-official': ['/s/abcde', '文章内容', '发表']
}
const selected = process.env.FREESOCIAL_CHANNELS
for (const id of selected === 'all' ? Object.keys(matrix) : selected?.split(',') || ['mastodon'])
  test(
    id + ' · selected local model → DSphere → private disposable publisher → durable history',
    { timeout: 280000 },
    async (t) => {
      const endpoint = process.env.FREESOCIAL_LOCAL_MODEL_URL
      assert(
        endpoint && /^http:\/\/127\.0\.0\.1:\d+\/v1$/.test(endpoint),
        'Choose a local chat completions server'
      )
      const b = await detect(AbortSignal.timeout(12000))
      assert.equal(b.instances.length, 1)
      const instance = b.instances[0].id
      const f = fixture(t)
      const rule = channels[id]
      assert(rule || id === 'mastodon')
      const [post, editor, submit] = matrix[id] || ['/@ferry/12345']
      const profile = (rule?.profile || '/@') + 'ferry',
        trend = rule?.trend || '/explore'
      const video = rule?.media === 'video'
      const file = video ? join(f.dir, 'clip.mp4') : resolve('build/icon.png')
      if (video)
        assert.equal(
          spawnSync('ffmpeg', [
            '-loglevel',
            'error',
            '-f',
            'lavfi',
            '-i',
            'color=c=blue:s=320x240:d=1',
            '-an',
            '-pix_fmt',
            'yuv420p',
            '-c:v',
            'libx264',
            file
          ]).status,
          0
        )
      const mediaBytes = rule?.media === 'optional' ? null : readFileSync(file)
      const site = await fixtureSite(mediaBytes, {
        post,
        editor,
        submit,
        profile,
        trend,
        video,
        chinese: process.env.FREESOCIAL_ZH_TABLES === '1',
        title: !!rule?.title
      })
      t.after(() => site.close())
      t.after(() => closeConnector())
      const brand = (await f.call('workspace.create', { name: 'DSphere local test' })).active
      const remote = {
        accountName: 'Ferry test',
        accountId: 'fixture-only',
        enabled: true,
        appName: platforms.find((p) => p.id === id).name.en,
        appId: 'sample',
        allowedActions: ['get', 'open']
      }
      f.ports.work = async (_, __, op) => {
        assert.equal(op, 'get')
        return { account: remote, remark: '' }
      }
      f.ports.site = () => ({
        origin: site.origin,
        url: site.origin + '/compose',
        handle: '@ferry',
        profile,
        channel: rule ? id : undefined
      })
      f.ports.approve = async (a) => a.destination.startsWith(site.origin + '/')
      f.ports.session = (signal, instance, execute) =>
        browserSession(signal, instance, (run) =>
          execute(async (method, args, key) => {
            if (method === 'page.open') assert.ok(args.url.startsWith(site.origin + '/'))
            if (method === 'wizard.collect') args = { ...args, maxRecords: 5 }
            const result = await run(method, args, key)
            if (method === 'upload' || method === 'page.action')
              console.log('DSphere step', args.action || 'stage', result?.success ?? !!result?.uploadId)
            return result
          })
        )
      const account = await f.call('work.import', {
        brand,
        instance,
        accountId: remote.accountId,
        accountName: remote.accountName,
        appId: remote.appId,
        handle: rule ? 'ferry' : 'ferry@mastodon.social'
      })
      const engine = await f.call('profile.save', {
        brand,
        provider: 'custom',
        model: process.env.FREESOCIAL_LOCAL_MODEL || 'local-test',
        region: 'custom',
        baseUrl: endpoint,
        protocol: 'chat-completions',
        key: ''
      })
      const source = doc(brand)
      await f.call('brief.save', source)
      f.ports.selectMedia = async () => file
      const media = mediaBytes && (await f.call('media.import', { brand }))
      const version = await f.call('brief.save', {
        ...doc(brand),
        account,
        source: source.id,
        attachments: media ? [media.id] : [],
        title: 'Bay crossing',
        body: 'Crossing the bay at dawn'
      })
      const args = {
        brand,
        engine,
        account,
        instance,
        id: version.id,
        revision: 1,
        audience: 'public',
        due: null,
        permitted: true
      }
      await f.call('delivery.approve', args)
      assert.equal(site.count(), 1)
      const rows = await f.call('social.list', { brand })
      assert.equal(rows.jobs[0].state, 'verified')
      assert.equal(rows.watches[0].url, site.origin + post)
      console.log('PASS single approved local post and permalink')
      await f.call('watch.refresh', { brand, id: rows.watches[0].id })
      console.log('PASS refresh through DSphere')
      await f.call('watch.save', {
        brand,
        kind: 'trend',
        account,
        engine,
        url: site.origin + trend,
        permitted: true,
        interval: 0,
        threshold: null
      })
      f.restart()
      const saved = await f.call('social.list', { brand })
      const watch = saved.watches.find((w) => w.kind === 'post')
      assert.equal(watch.history[0].metrics.reads, 120)
      assert.equal(watch.history[0].metrics.likes, 0)
      assert.equal(watch.comments.length, 5)
      assert.equal(saved.watches.find((w) => w.kind === 'trend').history[0].items.length, 5)
      await assert.rejects(f.call('delivery.approve', args), /duplicate/)
      assert.equal(site.count(), 1)
      if (process.env.FREESOCIAL_SOCIAL_SCREENSHOTS) {
        const profile = join(f.dir, 'capture')
        mkdirSync(profile)
        f.app.state.db.prepare('VACUUM INTO ?').run(join(profile, 'workspace.sqlite'))
        const window = spawnSync(
          electron,
          [
            'scripts/social-window.mjs',
            profile,
            resolve('out/main/index.js'),
            resolve(process.env.FREESOCIAL_SOCIAL_SCREENSHOTS)
          ],
          { timeout: 25000, stdio: 'inherit' }
        )
        assert.equal(window.status, 0)
      }
      console.log('PASS reopened SQLite, reads, zero likes, 5 comments, 5 trends, duplicate guard')
    }
  )
