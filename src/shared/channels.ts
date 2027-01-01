export type Channel = {
  origin: string
  compose: string
  trend: string
  profile: string
  permalink: RegExp
  manual?: boolean
  media: 'optional' | 'video' | 'photos' | 'cover'
  title: number
  limit: number
  start: RegExp
  editor: RegExp
  submit: RegExp
  draft?: RegExp
  feed?: string
}
export const channels: Record<string, Channel> = {
  douyin: {
    origin: 'https://www.douyin.com',
    compose: 'https://creator.douyin.com/creator-micro/content/upload',
    trend: '/hot',
    profile: '/user/',
    permalink: /^\/video\/\d+$/,
    media: 'video',
    title: 0,
    limit: 1000,
    start: /^(发布视频|上传视频|发布作品)$/,
    editor: /视频描述|作品描述|作品简介|添加作品简介|填写作品描述|description|caption/i,
    submit: /^(发布|立即发布|发布作品|publish)$/i,
    draft: /^(存草稿|保存草稿|暂存草稿|save draft)$/i,
    feed: 'https://creator.douyin.com/creator-micro/content/manage'
  },
  tiktok: {
    origin: 'https://www.tiktok.com',
    compose: 'https://www.tiktok.com/tiktokstudio/upload',
    trend: '/explore',
    profile: '/@',
    permalink: /^\/@[\w.-]+\/video\/\d+$/,
    media: 'video',
    title: 0,
    limit: 2200,
    start: /^(upload video|select video|上传视频)$/i,
    editor: /caption|description|describe your video|视频描述|作品描述/i,
    submit: /^(post|publish|发布)$/i,
    draft: /^(save draft|保存草稿|存草稿)$/i,
    feed: 'https://www.tiktok.com/tiktokstudio/content'
  },
  x: {
    origin: 'https://x.com',
    compose: 'https://x.com/compose/post',
    trend: '/explore/tabs/trending',
    profile: '/',
    permalink: /^\/[\w]+\/status\/\d+$/,
    manual: true,
    media: 'optional',
    title: 0,
    limit: 280,
    start: /^(post|发帖)$/i,
    editor: /post text|what.s happening|有什么新鲜事|帖子正文/i,
    submit: /^(post|发帖|发布)$/i
  },
  facebook: {
    origin: 'https://www.facebook.com',
    compose: 'https://www.facebook.com/',
    trend: '/watch/',
    profile: '/',
    permalink: /^\/[\w.]+\/posts\/[\w]+$/,
    media: 'optional',
    title: 0,
    limit: 63206,
    start: /^(create post|what.s on your mind\??|创建帖子|发帖)$/i,
    editor: /what.s on your mind|create a public post|post text|分享新鲜事|在想什么/i,
    submit: /^(post|publish|发布|发帖)$/i,
    draft: /^(save draft|保存草稿)$/i
  },
  linkedin: {
    origin: 'https://www.linkedin.com',
    compose: 'https://www.linkedin.com/feed/',
    trend: '/news/',
    profile: '/in/',
    permalink: /^\/(?:feed\/update\/urn:li:activity:\d+|posts\/[\w%-]+)\/?$/,
    manual: true,
    media: 'optional',
    title: 0,
    limit: 3000,
    start: /^(start a post|发起帖子)$/i,
    editor: /text editor for creating content|what do you want to talk about|post text|分享您的见解/i,
    submit: /^(post|发布)$/i
  },
  xiaohongshu: {
    origin: 'https://www.xiaohongshu.com',
    compose: 'https://creator.xiaohongshu.com/publish/publish',
    trend: '/explore',
    profile: '/user/profile/',
    permalink: /^\/explore\/[a-zA-Z0-9]+$/,
    media: 'photos',
    title: 20,
    limit: 1000,
    start: /^(上传图文|发布图文|图文笔记)$/,
    editor: /笔记正文|填写正文|添加正文|输入正文|正文描述|输入笔记|note body/i,
    submit: /^(发布|发布笔记|publish)$/i,
    draft: /^(暂存离开|存草稿|保存草稿|save draft)$/i,
    feed: 'https://creator.xiaohongshu.com/new/note-manager'
  },
  'weixin-official': {
    origin: 'https://mp.weixin.qq.com',
    compose: 'https://mp.weixin.qq.com/',
    trend: '/',
    profile: '/mp/profile_ext?action=home&__biz=',
    permalink: /^\/s\/[\w-]{3,128}$/,
    media: 'cover',
    title: 64,
    limit: 20000,
    start: /^(写新图文|新的创作|写文章|图文消息|新建图文|文章)$/,
    editor: /正文|文章内容|内容编辑|article body/i,
    submit: /^(发表|发布|发表文章|publish)$/i,
    draft: /^(保存为草稿|保存草稿|存草稿|save draft)$/i,
    feed: 'https://mp.weixin.qq.com/'
  }
}
export function channelFor(platform: string) {
  return Object.hasOwn(channels, platform) ? channels[platform] : undefined
}
export function channelProblem(channel: Channel, body: string, title: string, files: string[]) {
  if (!body.trim() || Array.from(body).length > channel.limit) return 'body'
  if (channel.title && (!title.trim() || Array.from(title).length > channel.title)) return 'title'
  const images = files.every((m) => ['image/png', 'image/jpeg'].includes(m))
  const video = files.length === 1 && ['video/mp4', 'video/quicktime'].includes(files[0])
  if (channel.media === 'video' && !video) return 'video'
  if (channel.media === 'photos' && (!files.length || files.length > 9 || !images)) return 'photos'
  if (channel.media === 'cover' && (files.length !== 1 || !images)) return 'cover'
  if (channel.media === 'optional' && !(video || (images && files.length <= 4))) return 'optional'
  return null
}

export const postExamples: Record<string, string> = {
  douyin: '/video/123456789',
  tiktok: '/@name/video/123456789',
  facebook: '/name/posts/123456789',
  xiaohongshu: '/explore/abc123',
  'weixin-official': '/s/abc123'
}
