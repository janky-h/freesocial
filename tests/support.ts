import { siteFor } from '../src/features/social'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mkdtempSync, rmSync } from 'node:fs'
import type { TestContext } from 'node:test'
import { openDb } from '../src/main/runtime/core/storage'
import { Runtime } from '../src/main/runtime/core/dispatch'
import type { Ports } from '../src/main/runtime/core/operation'
import type { Input, Key, Output } from '../src/shared/api'
import { randomUUID } from 'node:crypto'
import type { ActiveJob } from '../src/shared/types'
export function fixture(t: TestContext, onJobs?: (jobs: ActiveJob[]) => void) {
  const dir = mkdtempSync(join(tmpdir(), 'FreeSocial 测试 '))
  const keys = new Map<string, string>()
  const ports: Ports = {
    site: siteFor,
    session: async () => {
      throw Error('unexpected browser')
    },
    approve: async () => false,
    agentPaths: async () => [],
    planAgent: async () => {
      throw Error('unexpected agent')
    },
    work: async () => {
      throw new Error('unexpected')
    },
    confirmWork: async () => false,
    selectFolder: async () => dir,
    selectMedia: async () => undefined,
    selectChatFiles: async () => [],
    sessionsDir: join(dir, 'sessions'),
    openPath: async () => {},
    saveSecret: (id, k) => keys.set(id, k),
    readSecret: (id) => keys.get(id)!,
    deleteSecret: (id) => keys.delete(id),
    detect: async () => ({ status: 'offline', instances: [] }),
    confirm: async () => false
  }
  let runtime: Runtime
  function open() {
    runtime = new Runtime(openDb(join(dir, 'app.sqlite')), ports, () => {}, 'en', onJobs)
  }
  open()
  function close() {
    runtime.dispose()
    runtime.state.db.close()
  }
  t.after(() => {
    close()
    rmSync(dir, { recursive: true, force: true })
  })
  return {
    dir,
    ports,
    keys,
    get app() {
      return runtime
    },
    restart() {
      close()
      open()
    },
    async call<K extends Key>(op: K, data: Input<K>): Promise<Output<K>> {
      const reply = await runtime.dispatch({ v: 1, op, data })
      if (!reply.ok) throw new Error(reply.error)
      return reply.result as Output<K>
    }
  }
}
export function doc(brand: string) {
  return {
    brand,
    id: randomUUID(),
    title: '沿海 / Field notes',
    body: '海边。\nClear sky. 🐚',
    account: null,
    source: null,
    revision: 0,
    attachments: [] as string[],
    reminder: null
  }
}
