import { traceEvent, traceSpan } from '../../main/runtime/core/trace'
import { viewportJpeg } from './viewportJpeg'
import { browserResult, installedBrowser } from './browser'
import type { Ports } from '../../main/runtime/core/operation'
import type { Session, Method } from '../social/ports'
import { randomUUID } from 'node:crypto'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { pageOpenFailure } from '../social/postOpen'
import { resolveCommand } from './connectorSelection'
import type { BrowserStatus } from '../../shared/types'
import { z } from 'zod'
import { execFile } from 'node:child_process'
import { posix } from 'node:path'
import { promisify } from 'node:util'
const response = z.object({
  ok: z.boolean(),
  data: z
    .array(
      z.object({
        instanceId: z.string(),
        displayName: z.string().optional(),
        browser: z
          .object({
            displayName: z.string().optional(),
            product: z.unknown().optional()
          })
          .optional(),
        product: z.unknown().optional()
      })
    )
    .optional(),
  setup: z.object({ status: z.string() }).optional()
})
export function parseInstances(raw: unknown): BrowserStatus {
  const r = response.safeParse(raw)
  if (!r.success || !r.data.ok) return { status: 'unavailable', instances: [] }
  const instances = (r.data.data ?? []).map((v, i) => ({
    id: v.instanceId,
    name: v.browser?.displayName || v.displayName || 'DSphere ' + (i + 1)
  }))
  return { status: instances.length ? 'online' : r.data.setup?.status || 'offline', instances }
}
export function isRetryableWorkReadError(raw: unknown): boolean {
  const err = z
    .object({
      ok: z.literal(false),
      error: z.object({
        retryable: z.literal(true),
        dispatchStatus: z.literal('not-dispatched')
      })
    })
    .safeParse(raw)
  return err.success
}
export function parseWorkReply(op: Parameters<Ports['work']>[2], raw: unknown) {
  if (op === 'open') {
    const denied = z
      .object({
        ok: z.literal(false),
        error: z.object({
          code: z.literal('POLICY_DENIED'),
          reason: z.string().optional(),
          details: z.object({ reason: z.string().optional(), code: z.string().optional() }).optional(),
          hint: z.string().optional()
        })
      })
      .safeParse(raw)
    if (denied.success) {
      const { reason, details, hint } = denied.data.error
      const limited = [reason, details?.reason, details?.code, hint].some((value) =>
        value?.includes('APP_ACCOUNTS_OPEN_LIMIT')
      )
      return { status: limited ? 'open-limit' : 'denied' }
    }
  }
  const gateway = z
    .object({
      ok: z.literal(true),
      data: z.object({
        status: z.string(),
        data: z.unknown()
      })
    })
    .safeParse(raw)
  requireThat(gateway.success, 'connection')
  if (op === 'create' || op === 'open' || op === 'operations.get') {
    const result = z
      .object({
        status: z.string(),
        operationId: z.string().optional(),
        accountId: z.string().optional(),
        pageContextId: z.string().optional(),
        autofill: z.object({ status: z.string(), reason: z.string().optional() }).optional()
      })
      .safeParse(gateway.data.data.data)
    requireThat(result.success, 'connection')
    return result.data
  }
  const inner = z
    .object({
      status: z.enum(['available', 'succeeded']),
      data: z.record(z.string(), z.unknown())
    })
    .safeParse(gateway.data.data.data)
  requireThat(inner.success, 'connection')
  return inner.data.data
}
export function discoveryEnvironment(env: NodeJS.ProcessEnv): Record<string, string> {
  return env.TMPDIR ? { TMPDIR: env.TMPDIR } : {}
}
async function darwinUserTemp() {
  const { stdout } = await promisify(execFile)('/usr/bin/getconf', ['DARWIN_USER_TEMP_DIR'], {
    timeout: 2000,
    encoding: 'utf8'
  })
  return stdout
}
// DSphere Browser listens in the per-user directory macOS assigns. A launcher may override TMPDIR.
export async function connectorEnvironment(
  env: NodeJS.ProcessEnv = process.env,
  os: NodeJS.Platform = process.platform,
  userTemp: () => Promise<string> = darwinUserTemp
): Promise<Record<string, string>> {
  if (os === 'darwin') {
    const dir = (await userTemp().catch(() => '')).trim()
    if (posix.isAbsolute(dir)) return { TMPDIR: dir }
  }
  return discoveryEnvironment(env)
}
import { Issue, requireThat } from '../../main/runtime/core/storage'

function waitWithSignal<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason)
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason)
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(
      (v) => {
        signal.removeEventListener('abort', onAbort)
        resolve(v)
      },
      (err) => {
        signal.removeEventListener('abort', onAbort)
        reject(err)
      }
    )
  })
}

export function createClientPool<T extends { close: () => Promise<void> }>(
  connect: () => Promise<{ client: T; onClose: (fn: () => void) => void }>
) {
  let active: T | null = null
  let connecting: Promise<T> | null = null

  function getClient(signal: AbortSignal): Promise<T> {
    if (signal.aborted) return Promise.reject(signal.reason)
    if (active) return Promise.resolve(active)
    if (!connecting) {
      connecting = connect()
        .then(({ client, onClose }) => {
          active = client
          onClose(() => {
            if (active === client) active = null
          })
          return client
        })
        .finally(() => {
          connecting = null
        })
    }
    return waitWithSignal(connecting, signal)
  }

  return {
    async use<R>(signal: AbortSignal, fn: (client: T) => Promise<R>): Promise<R> {
      const client = await getClient(signal)
      return await fn(client)
    },
    async close(): Promise<void> {
      const current = active
      active = null
      if (current) await current.close().catch(() => {})
    }
  }
}

// Keep one persistent DSphere MCP stdio caller session across requests so
// caller-scoped account operations (accounts.open / create -> operations.get)
// and page previews share the same caller identity.
const mcpPool = createClientPool<Client>(async () => {
  const command = await resolveCommand()
  const client = new Client({ name: 'freesocial', version: '0.6.0' })
  const transport = new StdioClientTransport({
    command,
    env: await connectorEnvironment(),
    args: ['mcp', 'serve', '--stdio'],
    stderr: 'ignore',
    maxBufferSize: 1024 * 1024
  })
  const listeners: Array<() => void> = []
  let closed = false
  const notifyClosed = () => {
    if (closed) return
    closed = true
    for (const fn of listeners) fn()
  }
  transport.onclose = notifyClosed
  transport.onerror = notifyClosed
  client.onclose = notifyClosed
  try {
    await traceSpan('dsphere.connect', () =>
      client.connect(transport, { timeout: 8000, signal: AbortSignal.timeout(8000) })
    )
  } catch (err) {
    await client.close().catch(() => {})
    throw err
  }
  return {
    client,
    onClose: (fn) => {
      if (closed) fn()
      else listeners.push(fn)
    }
  }
})

export function closeConnector() {
  return mcpPool.close()
}

async function withClient<T>(signal: AbortSignal, fn: (client: Client) => Promise<T>): Promise<T> {
  return mcpPool.use(signal, fn)
}
export async function detect(signal: AbortSignal): Promise<BrowserStatus> {
  const [connection, local] = await Promise.all([connectionStatus(signal), installedBrowser(signal)])
  signal.throwIfAborted()
  const result = browserResult(connection, local)
  switch (result.status) {
    case 'online':
      traceEvent('browser.online')
      break
    case 'offline':
      traceEvent('browser.offline')
      break
    case 'browser-running-disconnected':
      traceEvent('browser.disconnected')
      break
    case 'browser-not-installed':
      traceEvent('browser.not-installed')
      break
    default:
      traceEvent('browser.unavailable')
  }
  return result
}
export async function launchBrowser(signal: AbortSignal): Promise<BrowserStatus> {
  await withClient(signal, async (client) => {
    await traceSpan('dsphere.launch', () =>
      client.callTool({ name: 'dsagent_launch_browser', arguments: {} }, undefined, {
        timeout: 20000,
        signal
      })
    )
  }).catch((error) => {
    throw error instanceof Issue ? error : new Issue('connection')
  })
  return detect(signal)
}
async function connectionStatus(signal: AbortSignal): Promise<BrowserStatus> {
  const result = (status: string) => ({ status, instances: [] })
  return withClient(signal, async (client) => {
    const raw = await traceSpan('dsphere.instances', () =>
      client.callTool({ name: 'dsagent_list_instances', arguments: {} }, undefined, {
        timeout: 8000,
        signal
      })
    )
    return parseInstances(raw.structuredContent)
  }).catch((e) =>
    result(e instanceof Issue && e.code === 'browser-incompatible' ? e.code : 'unavailable')
  )
}
export async function workRequest(
  signal: AbortSignal,
  instance: string,
  op: Parameters<Ports['work']>[2],
  args: Record<string, unknown>,
  key?: string
) {
  try {
    return await traceSpan(`work.${op}`, () =>
      withClient(signal, async (client) => {
        const write = op === 'update' || op === 'create' || op === 'open'
        requireThat(!write || !!key)
        const invoke = () =>
          client.callTool(
            {
              name: write ? 'dsagent_invoke' : 'dsagent_read',
              arguments: {
                instanceId: instance,
                method: 'dsagent.accounts.' + op,
                args,
                ...(write ? { idempotencyKey: key } : {})
              }
            },
            undefined,
            { signal, timeout: op === 'create' ? 260000 : op === 'open' ? 60000 : 30000 }
          )
        let raw = await invoke()
        if (!write && isRetryableWorkReadError(raw.structuredContent) && !signal.aborted) {
          traceEvent('work.retry')
          await new Promise<void>((resolve, reject) => {
            const timer = setTimeout(resolve, 1500)
            signal.addEventListener(
              'abort',
              () => {
                clearTimeout(timer)
                reject(signal.reason)
              },
              { once: true }
            )
          })
          raw = await invoke()
        }
        return parseWorkReply(op, raw.structuredContent)
      })
    )
  } catch (error) {
    throw error instanceof Issue ? error : new Issue('connection')
  }
}

const calls: Partial<Record<Method, string>> = {
  'execution.wait': 'dsagent_execution_wait',
  upload: 'dsagent_upload_file',
  'page.open': 'dsagent_page_open',
  'page.action': 'dsagent_page_act',
  'page.actions': 'dsagent_page_act_many',
  'page.find': 'dsagent_page_find',
  'page.observe': 'dsagent_page_observe',
  'page.script': 'dsagent_page_script',
  'page.markdown': 'dsagent_page_markdown',
  'wizard.collect': 'dsagent_wizard_collect',
  'wizard.choose': 'dsagent_wizard_choose',
  'page.wait': 'dsagent_page_wait'
}
const effects = new Set<Method>([
  'execution.run',
  'execution.stop',
  'wizard.cancel',
  'wizard.choose',
  'page.open',
  'page.focus',
  'page.script',
  'page.action',
  'page.actions',
  'wizard.collect',
  'agent.work.step',
  'agent.work.finish',
  'site.knowledge.record'
])
export const browserSession: Session = (signal, instance, run) =>
  withClient(signal, async (client) => {
    return run((method, args, key, deadline) =>
      traceSpan(`dsphere.${method}`, async () => {
        const write = effects.has(method)
        const cleanup = [
          'agent.work.finish',
          'agent.work.step',
          'wizard.cancel',
          'execution.stop'
        ].includes(method)
        if (!cleanup) signal.throwIfAborted()
        const params = {
          instanceId: instance,
          ...(write ? { idempotencyKey: key || randomUUID() } : {})
        }
        const result = await client.callTool(
          {
            name: calls[method] ?? (write ? 'dsagent_invoke' : 'dsagent_read'),
            arguments: calls[method]
              ? { ...params, ...args }
              : { ...params, method: 'dsagent.' + method, args }
          },
          undefined,
          {
            // Managed page opens and collection can outlast the default RPC deadline.
            timeout: cleanup
              ? 6000
              : method === 'page.open'
                ? 150000
                : method === 'wizard.collect'
                  ? 125000
                  : 45000,
            signal: cleanup ? undefined : deadline ? AbortSignal.any([signal, deadline]) : signal
          }
        )
        if (method === 'upload') {
          const file = z
            .object({ ok: z.literal(true), data: z.object({ uploadId: z.string().min(1) }) })
            .safeParse(result.structuredContent)
          requireThat(file.success, 'connection')
          return file.data.data
        }
        const reply = z
          .object({ ok: z.literal(true), data: z.object({ data: z.unknown() }) })
          .safeParse(result.structuredContent)
        if (!reply.success && method === 'page.open') throw pageOpenFailure(result.structuredContent)
        requireThat(reply.success, 'connection')
        if (method === 'page.visual.observe') {
          return viewportJpeg(reply.data.data.data, result.content, args)
        }
        return reply.data.data.data
      })
    )
  }).catch((e) => {
    throw e instanceof Issue ? e : new Issue('connection')
  })
