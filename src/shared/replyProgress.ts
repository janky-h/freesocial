export const replyJobId = (requestId: string) => 'comment-reply:' + requestId
export const replyDraftLane = (engine: string) => 'reply-engine:' + engine

export const replySteps = {
  queued: { en: 'Wait for an available slot', 'zh-CN': '等待任务开始' },
  context: { en: 'Check saved post and comment', 'zh-CN': '核对已保存的作品和评论' },
  engine: { en: 'Prepare the selected engine', 'zh-CN': '准备所选引擎' },
  approve: { en: 'Review and approve', 'zh-CN': '审核并确认' },
  generate: { en: 'Draft a reply', 'zh-CN': '生成回复草稿' },
  validate: { en: 'Check the draft', 'zh-CN': '检查回复草稿' },
  account: { en: 'Verify the sending account', 'zh-CN': '核验回复账号' },
  open: { en: 'Open the post in DSphere', 'zh-CN': '在 DSphere 中打开作品' },
  thread: { en: 'Find the original comment', 'zh-CN': '定位原评论' },
  compose: { en: 'Enter the approved reply', 'zh-CN': '填写已确认的回复' },
  send: { en: 'Submit the reply', 'zh-CN': '提交回复' },
  verify: { en: 'Verify the reply in the thread', 'zh-CN': '在原评论下核验回复' },
  save: { en: 'Mark the comment read locally', 'zh-CN': '在本机将评论标为已读' }
} as const
export type ReplyStep = keyof typeof replySteps
export type ReportReply = (step: ReplyStep) => void
const start: ReplyStep[] = ['queued', 'context', 'engine', 'approve']
export const draftSteps: ReplyStep[] = [...start, 'generate', 'validate']
export const deliverySteps: ReplyStep[] = [
  ...start,
  'account',
  'open',
  'thread',
  'compose',
  'send',
  'verify',
  'save'
]
