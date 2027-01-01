import type { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { stat } from 'node:fs/promises'
import { z } from 'zod'
import { id, operation, scope, type Context } from '../../main/runtime/core/operation'
import { pref, requireThat, setPref, transaction } from '../../main/runtime/core/storage'
import { agentFor } from '../../shared/agents'
import { requestText } from '../providers'

// A service belongs to one detected agent in one workspace. No redirects or credentials.
const endpoint = z.strictObject({
  port: z.number().int().min(1024).max(65535),
  model: z
    .string()
    .trim()
    .min(1)
    .max(160)
    .regex(/^[^\p{Cc}]+$/u)
})
const record = endpoint.extend({ revision: id })
const name = (brand: string, agent: string) => 'agent-service:' + brand + ':' + agent
function service(db: DatabaseSync, brand: string, agent: string) {
  const raw = pref(db, name(brand, agent))
  return raw ? record.parse(JSON.parse(raw)) : undefined
}
export function services(db: DatabaseSync, brand: string) {
  const prefix = name(brand, '')
  const rows = db.prepare('SELECT name,value FROM settings WHERE name GLOB ?').all(prefix + '*')
  return Object.fromEntries(
    rows.map((row) => [
      String(row.name).slice(prefix.length),
      record.parse(JSON.parse(String(row.value)))
    ])
  )
}
export const configureService = operation(
  z.strictObject({
    ...scope,
    engine: z.string().refine((key) => !!agentFor(key)),
    revision: id.nullable(),
    connection: endpoint.nullable()
  }),
  async (c, a) => {
    if (a.connection)
      requireThat((await c.ports.agentPaths(c.signal, a.engine)).length, 'agent-unavailable')
    requireThat(c.active === a.brand, 'forbidden')
    c.signal.throwIfAborted()
    transaction(c.db, () => {
      requireThat((service(c.db, a.brand, a.engine)?.revision ?? null) === a.revision, 'stale')
      const setting = name(a.brand, a.engine)
      if (a.connection)
        setPref(c.db, setting, JSON.stringify({ ...a.connection, revision: randomUUID() }))
      else c.db.prepare('DELETE FROM settings WHERE name=?').run(setting)
    })
    return true
  }
)
export async function localService(c: Context, brand: string, key: string) {
  const saved = service(c.db, brand, key)
  if (!saved) return
  const target = 'http://127.0.0.1:' + saved.port + '/v1/chat/completions'
  const locations = await c.ports.agentPaths(c.signal, key)
  requireThat(locations.length, 'agent-unavailable')
  async function identity() {
    const files = await Promise.all(
      locations.map(async (path) => {
        const info = await stat(path)
        requireThat(info.isFile(), 'stale')
        return [path, info.size, info.mtimeMs, info.ino]
      })
    )
    c.signal.throwIfAborted()
    requireThat(c.active === brand && service(c.db, brand, key)?.revision === saved?.revision, 'stale')
    return JSON.stringify([key, files, saved])
  }
  const signature = await identity()
  return {
    key,
    signature,
    destination: target + ' · ' + saved.model,
    ask: async (text: string) => {
      requireThat((await identity()) === signature, 'stale')
      const reply = await requestText(
        c,
        target,
        { 'Content-Type': 'application/json' },
        {
          model: saved.model,
          stream: false,
          tool_choice: 'none',
          messages: [{ role: 'user', content: text }]
        }
      )
      requireThat((await identity()) === signature, 'stale')
      return reply
    }
  }
}
