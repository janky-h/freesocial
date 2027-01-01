import { directExecutable } from '../../shared/agents'
import type { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import { transaction } from '../../main/runtime/core/storage'

export type AgentDetection = { id: string; locations: string[]; version: string | null }

export function readInventory(db: DatabaseSync) {
  return db
    .prepare('SELECT id,detected,locations,version,checkedAt,lastSeen FROM local_agents')
    .all()
    .map((row) => {
      const locations = z.array(z.string()).parse(JSON.parse(String(row.locations)))
      return {
        id: String(row.id),
        detected: row.detected === 1,
        direct:
          row.detected === 1 &&
          !!directExecutable(String(row.id), locations, process.platform === 'win32'),
        locations,
        version: row.version as string | null,
        checkedAt: Number(row.checkedAt),
        lastSeen: row.lastSeen as number | null
      }
    })
}

export function saveInventory(db: DatabaseSync, results: AgentDetection[]) {
  transaction(db, () => {
    const checkedAt = Date.now()
    const upsert = db.prepare(`
      INSERT INTO local_agents(id,detected,locations,version,checkedAt,lastSeen)
      VALUES(?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET
        detected=excluded.detected, checkedAt=excluded.checkedAt,
        locations=CASE WHEN excluded.detected THEN excluded.locations ELSE local_agents.locations END,
        version=CASE WHEN excluded.detected THEN excluded.version ELSE local_agents.version END,
        lastSeen=COALESCE(excluded.lastSeen, local_agents.lastSeen)
    `)
    for (const { id, locations, version } of results) {
      const found = locations.length > 0
      upsert.run(
        id,
        Number(found),
        JSON.stringify(locations),
        version,
        checkedAt,
        found ? checkedAt : null
      )
    }
  })
  return readInventory(db)
}
