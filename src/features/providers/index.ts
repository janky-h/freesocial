import { traceEvent, traceSpan } from '../../main/runtime/core/trace'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { scope, operation, id, type Context } from '../../main/runtime/core/operation'
import { requireThat, Issue, transaction } from '../../main/runtime/core/storage'
import type { Profile } from '../../shared/types'
import { providers } from '../../shared/catalog'
const api = z.enum(['messages', 'responses', 'chat-completions'])
export const localModel = (raw: string) =>
  /^http:\/\/127\.0\.0\.1:\d{4,5}\/v1\/?$/.test(raw) && Number(new URL(raw).port) >= 1024
export function endpoint(raw: string) {
  let u: URL
  try {
    u = new URL(raw)
  } catch {
    throw new Issue('invalid')
  }
  requireThat(
    (u.protocol === 'https:' || localModel(raw)) &&
      !u.username &&
      !u.password &&
      !u.search &&
      !u.hash &&
      !raw.includes('{') &&
      !raw.includes('}') &&
      !raw.includes('\\')
  )
  return u.href.replace(/\/+$/, '')
}
async function sendCompletion(
  c: Context,
  opts: {
    base: string
    protocol: z.output<typeof api>
    model: string
    secret: string
    local: boolean
    task: 'test' | 'generate' | 'approved-step'
    prompt: string
    choices?: string[]
  }
) {
  const { base, protocol, model, secret, local, task, prompt, choices } = opts
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  const payload: Record<string, unknown> = { model }
  let path = '/chat/completions'
  if (protocol === 'messages') {
    path = '/messages'
    headers['x-api-key'] = secret
    headers['anthropic-version'] = '2023-06-01'
    payload.max_tokens = task === 'test' ? 32 : 3000
  } else if (!local) headers.Authorization = 'Bearer ' + secret
  if (local && choices) {
    payload.temperature = 0
    payload.max_tokens = 96
    payload.response_format = {
      type: 'json_schema',
      json_schema: {
        name: 'decision',
        strict: true,
        schema: {
          type: 'object',
          properties: { choice: { type: 'string', enum: [...choices, 'stop'] } },
          required: ['choice'],
          additionalProperties: false
        }
      }
    }
  }
  if (protocol === 'responses') {
    path = '/responses'
    payload.input = prompt
    payload.store = false
    payload.max_output_tokens = task === 'test' ? 64 : 3000
  } else {
    payload.messages = [{ role: 'user', content: prompt }]
    if (protocol === 'chat-completions' && task === 'test' && payload.max_tokens === undefined) {
      payload.max_tokens = 32
    }
  }
  return requestText(c, base + path, headers, payload, task === 'test')
}

export async function complete(
  c: Context,
  brand: string,
  key: string,
  task: 'test' | 'generate' | 'approved-step',
  prompt: string,
  choices?: string[],
  expectedRevision?: number
) {
  const p = stored(c, brand, key)
  requireThat(expectedRevision === undefined || expectedRevision === p.revision, 'stale')
  const ensureCurrent = () =>
    requireThat(c.active === brand && stored(c, brand, key).revision === p.revision, 'stale')
  const base = endpoint(p.baseUrl)
  if (task !== 'approved-step')
    requireThat(await c.ports.confirm(task, new URL(base).host, p.model), 'canceled')
  requireThat(c.active === brand, 'forbidden')
  c.signal.throwIfAborted()
  ensureCurrent()
  const local = localModel(base)
  const secret = local ? '' : c.ports.readSecret(p.vaultId ?? key)
  const text = await sendCompletion(c, {
    base,
    protocol: p.protocol as z.output<typeof api>,
    model: p.model,
    secret,
    local,
    task,
    prompt,
    choices
  })
  requireThat(c.active === brand, 'forbidden')
  ensureCurrent()
  return text
}
export async function requestText(
  c: Context,
  target: string,
  headers: Record<string, string>,
  payload: Record<string, unknown>,
  connectionProbe = false
): Promise<string> {
  return traceSpan('provider.request', async () => {
    try {
      const response = await fetch(target, {
        method: 'POST',
        redirect: 'error',
        headers,
        body: JSON.stringify(payload),
        signal: c.signal
      })
      traceEvent('provider.response', response.status)
      if (!response.ok) throw new Issue([401, 403].includes(response.status) ? 'denied' : 'connection')
      const reader = response.body?.getReader()
      requireThat(reader, 'connection')
      const chunks: Buffer[] = []
      let size = 0
      while (true) {
        const { value, done } = await reader.read()
        if (done) break
        size += value.length
        if (size > 2_000_000) {
          await reader.cancel()
          throw new Issue('size')
        }
        chunks.push(Buffer.from(value))
      }
      const data = JSON.parse(Buffer.concat(chunks).toString())
      if (
        data.base_resp &&
        typeof data.base_resp.status_code === 'number' &&
        data.base_resp.status_code !== 0
      ) {
        throw new Issue([1004, 2049].includes(data.base_resp.status_code) ? 'denied' : 'connection')
      }
      if (data.error) {
        const msg = String(data.error.message || data.error.code || '')
        throw new Issue(
          /auth|key|unauthoriz|forbidden|invalid_api_key/i.test(msg) ? 'denied' : 'connection'
        )
      }
      const text = [
        data.choices?.[0]?.message?.content,
        // A connectivity probe only needs evidence of a response. Never use reasoning as output.
        connectionProbe &&
        typeof data.choices?.[0]?.message?.reasoning_content === 'string' &&
        data.choices[0].message.reasoning_content.trim()
          ? 'OK'
          : undefined,
        data.content?.find((b: { text?: unknown }) => typeof b?.text === 'string' && b.text.trim())
          ?.text,
        data.output?.find((v: { type: string }) => v.type === 'message')?.content?.[0]?.text
      ].find((v): v is string => typeof v === 'string' && v.trim().length > 0)
      requireThat(typeof text === 'string' && text.length <= 250000, 'connection')
      return text
    } catch (err) {
      throw err instanceof Issue ? err : new Issue('connection')
    }
  })
}
const fields = {
  ...scope,
  provider: z.string(),
  region: z.string(),
  model: z.string().trim().min(1).max(160),
  baseUrl: z.string().max(512),
  protocol: api,
  key: z.union([
    z.literal(''),
    z
      .string()
      .trim()
      .min(1)
      .max(4096)
      .regex(/^[!-~]+$/)
  ])
}
const profileInput = z.strictObject(fields)
type Settings = z.output<typeof profileInput>
type Stored = Profile & { vaultId: string | null }
function stored(c: Context, brand: string, key: string) {
  const profile = c.db.prepare('SELECT * FROM profiles WHERE brand=? AND id=?').get(brand, key) as
    Stored | undefined
  requireThat(profile, 'forbidden')
  return profile
}
function validateProfile(a: Settings, old?: Stored) {
  const base = endpoint(a.baseUrl)
  if (localModel(base))
    requireThat(!a.key && a.provider === 'custom' && a.protocol === 'chat-completions')
  else if (!a.key)
    requireThat(
      old &&
        base === old.baseUrl &&
        a.protocol === old.protocol &&
        a.region === old.region &&
        a.provider === old.provider
    )
  if (a.provider !== 'custom') {
    const p = providers.find((p) => p.id === a.provider),
      r = p?.profiles.find((r) => r.region === a.region)
    requireThat(r && p?.protocol === a.protocol)
    const workspace = new URL(base).hostname.split('.')[0]
    requireThat(endpoint(r.baseUrl.replace('{WorkspaceId}', workspace)) === base)
  }
  return base
}
// Use a new vault file for every replacement. Only the committed row selects a file.
function saveProfile(c: Context, a: Settings, edit?: { id: string; revision: number }) {
  const profileId = edit?.id ?? randomUUID()
  let staged: string | undefined, retired: string | undefined
  try {
    transaction(c.db, () => {
      const old = edit ? stored(c, a.brand, edit.id) : undefined
      if (old) {
        requireThat(old.revision === edit?.revision, 'stale')
        requireThat(old.provider === a.provider, 'invalid')
      }
      const base = validateProfile(a, old)
      requireThat(
        !c.db
          .prepare('SELECT 1 FROM profiles WHERE brand=? AND baseUrl=? AND model=? AND id<>?')
          .get(a.brand, base, a.model, profileId),
        'duplicate'
      )
      let vaultId = old?.vaultId ?? null
      if (a.key) {
        const slot = old ? randomUUID() : profileId
        c.ports.saveSecret(slot, a.key)
        staged = slot
        vaultId = slot
      } else if (localModel(base)) vaultId = null
      if (old) {
        if ((a.key || localModel(base)) && !localModel(old.baseUrl)) retired = old.vaultId ?? old.id
        requireThat(
          c.db
            .prepare(
              'UPDATE profiles SET region=?, model=?, baseUrl=?, protocol=?, vaultId=?, revision=revision+1 WHERE brand=? AND id=? AND revision=?'
            )
            .run(a.region, a.model, base, a.protocol, vaultId, a.brand, profileId, old.revision).changes,
          'stale'
        )
      } else {
        c.db
          .prepare(
            'INSERT INTO profiles(id,brand,provider,region,model,baseUrl,protocol,vaultId) VALUES(?,?,?,?,?,?,?,?)'
          )
          .run(profileId, a.brand, a.provider, a.region, a.model, base, a.protocol, vaultId)
      }
    })
  } catch (error) {
    if (staged) c.ports.deleteSecret(staged)
    throw error
  }
  c.changed()
  if (retired) {
    try {
      c.ports.deleteSecret(retired)
    } catch {
      // SQLite already references the new settings. Do not ask the user to save again.
      return { id: profileId, cleanupPending: true }
    }
  }
  return { id: profileId, cleanupPending: false }
}
export const modelOps = {
  'profile.save': operation(profileInput, (c, a) => saveProfile(c, a).id),
  'profile.update': operation(
    z.strictObject({ ...fields, id, revision: z.number().int().positive() }),
    (c, a) => saveProfile(c, a, a)
  ),
  'profile.delete': operation(z.strictObject({ ...scope, id }), (c, { brand, id }) => {
    const p = stored(c, brand, id)
    requireThat(
      c.db
        .prepare('DELETE FROM profiles WHERE brand=? AND id=? AND revision=?')
        .run(brand, id, p.revision).changes,
      'stale'
    )
    if (!localModel(p.baseUrl)) c.ports.deleteSecret(p.vaultId ?? id)
    c.changed()
    return true
  }),
  'profile.test': operation(z.strictObject({ ...scope, id }), async (c, a) => {
    await complete(c, a.brand, a.id, 'test', 'Answer with OK.')
    return true
  }),
  'profile.testDraft': operation(
    z.strictObject({
      ...fields,
      id: id.optional(),
      revision: z.number().int().positive().optional()
    }),
    async (c, a) => {
      const old = a.id ? stored(c, a.brand, a.id) : undefined
      if (old) {
        requireThat(a.revision === undefined || old.revision === a.revision, 'stale')
        requireThat(old.provider === a.provider, 'invalid')
      }
      const base = validateProfile(a, old)
      const host = new URL(base).host
      requireThat(await c.ports.confirm('test', host, a.model), 'canceled')
      requireThat(c.active === a.brand, 'forbidden')
      c.signal.throwIfAborted()
      if (old) requireThat(stored(c, a.brand, old.id).revision === old.revision, 'stale')
      const local = localModel(base)
      const secret = local ? '' : a.key || c.ports.readSecret(old!.vaultId ?? old!.id)
      const started = Date.now()
      await sendCompletion(c, {
        base,
        protocol: a.protocol,
        model: a.model,
        secret,
        local,
        task: 'test',
        prompt: 'Answer with OK.'
      })
      requireThat(c.active === a.brand, 'forbidden')
      return { ok: true as const, host, model: a.model, latencyMs: Math.max(1, Date.now() - started) }
    }
  ),
  'profile.write': operation(
    z.strictObject({ ...scope, id, prompt: z.string().min(1).max(80000) }),
    (c, a) => complete(c, a.brand, a.id, 'generate', a.prompt)
  )
}
