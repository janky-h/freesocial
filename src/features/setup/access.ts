import { createHash, randomUUID } from 'node:crypto'
import { stat } from 'node:fs/promises'
import { z } from 'zod'
import { operation, scope, type Context } from '../../main/runtime/core/operation'
import { requireThat, pref, setPref, transaction } from '../../main/runtime/core/storage'
import { agentFor, directExecutable, supportsDirect } from '../../shared/agents'
import { harnessFiles } from './index'
import { invocation, localLaunch } from './launch'

export const agentKey = z
  .string()
  .max(100)
  .refine((key) => !!agentFor(key))
const nativeKey = agentKey.refine(supportsDirect)
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const storedKey = z.strictObject({ slot: z.uuid(), binding: z.string().length(64) })
const name = (brand: string, id: string) => 'agent-key:' + brand + ':' + id
function lookup(c: Context, brand: string, id: string) {
  const raw = pref(c.db, name(brand, id))
  return raw ? storedKey.parse(JSON.parse(raw)) : undefined
}
export async function prepareAgent(c: Context, brand: string, id: string) {
  requireThat(c.active === brand, 'forbidden')
  const locations = await c.ports.agentPaths(c.signal, id)
  const exe = directExecutable(id, locations, process.platform === 'win32')
  requireThat(exe, 'agent-unavailable')
  const launch = await localLaunch(id, exe)
  const { args, credential } = invocation(id)
  async function identity() {
    const paths = id === 'dsh' ? await harnessFiles(launch.exe) : [launch.exe]
    requireThat(paths, 'agent-unavailable')
    if (launch.node) paths.push(launch.node)
    const files = await Promise.all(
      paths.map(async (path) => {
        const info = await stat(path)
        requireThat(info.isFile(), 'stale')
        return [path, info.size, info.mtimeMs, info.ino]
      })
    )
    c.signal.throwIfAborted()
    requireThat(c.active === brand, 'forbidden')
    return files
  }
  const files = await identity()
  const binding = hash([brand, id, files, args, credential])
  const key = lookup(c, brand, id)
  const revision = hash([binding, key])
  const signature = JSON.stringify(key ? [id, files, args, key.slot] : [id, files, args])
  async function check() {
    const now = await identity()
    requireThat(
      hash([brand, id, now, args, credential]) === binding && lookup(c, brand, id)?.slot === key?.slot,
      'stale'
    )
  }
  return { launch, binding, revision, signature, credential, key, check }
}

export const agentAccess = {
  'agent.access': operation(z.strictObject({ ...scope, engine: nativeKey }), async (c, a) => {
    const current = await prepareAgent(c, a.brand, a.engine)
    return {
      credential: current.credential,
      revision: current.revision,
      exe: current.launch.exe,
      saved: !!current.key,
      changed: !!current.key && current.key.binding !== current.binding
    }
  }),
  'agent.key': operation(
    z.strictObject({
      ...scope,
      engine: nativeKey,
      revision: z.string().length(64),
      key: z
        .string()
        .trim()
        .min(1)
        .max(4096)
        .regex(/^[!-~]+$/)
        .nullable()
    }),
    async (c, a) => {
      const current = await prepareAgent(c, a.brand, a.engine)
      requireThat(current.revision === a.revision, 'stale')
      const setting = name(a.brand, a.engine)
      const slot = randomUUID()
      if (a.key) c.ports.saveSecret(slot, a.key)
      try {
        transaction(c.db, () => {
          requireThat(lookup(c, a.brand, a.engine)?.slot === current.key?.slot, 'stale')
          if (a.key) setPref(c.db, setting, JSON.stringify({ slot, binding: current.binding }))
          else c.db.prepare('DELETE FROM settings WHERE name=?').run(setting)
        })
      } catch (error) {
        if (a.key) c.ports.deleteSecret(slot)
        throw error
      }
      if (current.key) {
        try {
          c.ports.deleteSecret(current.key.slot)
        } catch {
          return { cleanupPending: true }
        }
      }
      return { cleanupPending: false }
    }
  )
}
