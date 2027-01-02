import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import { id, scope, operation, type Context } from '../../main/runtime/core/operation'
import { pref, transaction, Issue, requireThat } from '../../main/runtime/core/storage'
import { runLocalTriageForBrand } from '../triage'
import { engineId } from './engine'

type Target = { id: string; binding: string; reference: string | null }
type Plan = {
  brand: string
  revision: string
  engine: string
  identity: string
  targets: string
  time: string
  zone: string
  playbook: string
}
type Row = {
  account: string
  step: string
  status: string
  error: string | null
  at: number | null
  readings: number
}
type Services = {
  approve: (
    c: Context,
    brand: string,
    ids: string[],
    key: string,
    profiles: boolean,
    time: string,
    zone: string
  ) => Promise<{ identity: string; targets: Target[] }>
  read: (
    c: Context,
    plan: Plan,
    item: Target,
    step: string,
    check: () => void,
    run: string
  ) => Promise<{ readings: number; partial: boolean }>
}
const input = z.strictObject({
  ...scope,
  accounts: z.array(id).min(1).max(12),
  engine: engineId,
  profiles: z.boolean(),
  time: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .or(z.literal('')),
  zone: z.string().min(1).max(80)
})
export function localClock(now: number, zone: string) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(now)
  const map = Object.fromEntries(parts.map((x) => [x.type, x.value]))
  return { day: [map.year, map.month, map.day].join('-'), time: map.hour + ':' + map.minute }
}
export function dueBriefings(db: DatabaseSync, now: number) {
  if (pref(db, 'tray_mode') !== '1') return []
  const plans = db.prepare("SELECT * FROM briefing_plans WHERE time<>''").all() as Plan[]
  return plans.filter((p) => {
    const { day, time } = localClock(now, p.zone)
    return (
      time >= p.time &&
      !db
        .prepare('SELECT 1 FROM briefing_runs WHERE brand=? AND revision=? AND day=?')
        .get(p.brand, p.revision, day)
    )
  })
}
function rows(db: DatabaseSync, run: string) {
  return db
    .prepare(
      'SELECT account,step,status,error,at,readings FROM briefing_steps WHERE run=? ORDER BY rowid'
    )
    .all(run) as Row[]
}
function summary(c: Context, brand: string) {
  const plan = c.db.prepare('SELECT * FROM briefing_plans WHERE brand=?').get(brand) as Plan | undefined
  const run = c.db
    .prepare('SELECT * FROM briefing_runs WHERE brand=? ORDER BY rowid DESC LIMIT 1')
    .get(brand) as { id: string; started: number; status: string; revision: string } | undefined
  const tasks = run ? rows(c.db, run.id) : []
  const targets: Target[] = plan ? JSON.parse(plan.targets) : []
  return {
    config: plan
      ? {
          time: plan.time,
          zone: plan.zone,
          engine: plan.engine,
          accounts: targets.map((x) => x.id),
          profiles: targets.some((t) => t.reference !== null)
        }
      : null,
    run: run
      ? {
          ...run,
          canResume: plan?.revision === run.revision && run.status === 'partial',
          tasks: tasks.map((row) => ({
            ...row,
            lastSuccess: c.db
              .prepare(
                `SELECT MAX(s.at) t FROM briefing_steps s JOIN briefing_runs r ON r.id=s.run WHERE r.brand=? AND s.account=? AND s.step=? AND s.status='done'`
              )
              .get(brand, row.account, row.step)?.t as number | null
          }))
        }
      : null
  }
}
const budget = 15 * 60000
export function briefingFeature(services: Services) {
  async function execute(c: Context, plan: Plan, day: string | null, resume?: string) {
    const { db } = c,
      { brand, revision, playbook } = plan
    const run = resume || randomUUID()
    const started = Date.now()
    const targets = JSON.parse(plan.targets) as Target[]
    const ctx = Object.create(c) as Context
    Object.defineProperty(ctx, 'signal', {
      value: AbortSignal.any([c.signal, AbortSignal.timeout(budget)])
    })
    const check = () => {
      ctx.signal.throwIfAborted()
      requireThat(
        ctx.active === brand &&
          db.prepare('SELECT 1 FROM briefing_plans WHERE brand=? AND revision=?').get(brand, revision),
        'stale'
      )
      requireThat(
        !db.prepare("SELECT 1 FROM briefing_runs WHERE id=? AND status='stopping'").get(run),
        'canceled'
      )
      if (day)
        requireThat(
          !ctx.schedulesPaused?.() &&
            pref(db, 'tray_mode') === '1' &&
            localClock(Date.now(), plan.zone).day === day,
          'canceled'
        )
      requireThat(Date.now() < started + budget, 'timeout')
    }
    check()
    transaction(db, () => {
      requireThat(
        !db
          .prepare("SELECT 1 FROM briefing_runs WHERE brand=? AND status IN ('running','stopping')")
          .get(brand),
        'duplicate'
      )
      if (resume) {
        requireThat(
          db
            .prepare(
              "UPDATE briefing_runs SET status='running' WHERE brand=? AND id=? AND revision=? AND status='partial'"
            )
            .run(brand, run, revision).changes,
          'stale'
        )
        db.prepare(
          "UPDATE briefing_steps SET status='pending',error=NULL WHERE run=? AND status<>'done'"
        ).run(run)
        db.prepare("UPDATE playbook_runs SET status='running',finished_at=NULL WHERE id=?").run(run)
      } else {
        db.prepare(
          "INSERT INTO playbook_runs(id,brand,playbook_id,started_at,status) VALUES(?,?,?,?,'running')"
        ).run(run, brand, playbook, started)
        db.prepare("INSERT INTO briefing_runs VALUES(?,?,?,?,?,'running')").run(
          run,
          brand,
          revision,
          day,
          started
        )
        for (const target of targets)
          for (const step of target.reference ? ['profile', 'posts'] : ['posts']) {
            db.prepare(
              "INSERT INTO briefing_steps(run,account,step,status) VALUES(?,?,?,'pending')"
            ).run(run, target.id, step)
          }
      }
    })
    c.changed()
    const failing = new Set<string>()
    for (const row of rows(db, run)) {
      if (row.status === 'done' || failing.has(row.account)) continue
      const target = targets.find((t) => t.id === row.account)!
      const update = db.prepare(
        'UPDATE briefing_steps SET status=?,error=?,at=?,readings=? WHERE run=? AND account=? AND step=?'
      )
      try {
        check()
        update.run('reading', null, null, 0, run, row.account, row.step)
        c.changed()
        const result = await services.read(ctx, plan, target, row.step, check, run)
        check()
        update.run(
          result.partial ? 'partial' : 'done',
          null,
          Date.now(),
          result.readings,
          run,
          row.account,
          row.step
        )
      } catch (error) {
        const code = error instanceof Issue ? error.code : ctx.signal.aborted ? 'canceled' : 'connection'
        update.run('failed', code, Date.now(), 0, run, row.account, row.step)
        failing.add(row.account)
        if (ctx.signal.aborted || code === 'canceled') break
      }
    }
    db.prepare("UPDATE briefing_steps SET status='skipped' WHERE run=? AND status='pending'").run(run)
    const log = rows(db, run)
    const done = targets.filter((t) =>
      log.filter((r) => r.account === t.id).every((r) => r.status === 'done')
    ).length
    const status = done === targets.length ? 'done' : 'partial'
    const message =
      c.locale === 'en'
        ? done + ' of ' + targets.length + ' accounts refreshed'
        : done + '/' + targets.length + ' 个账号已刷新'
    if (!ctx.signal.aborted) runLocalTriageForBrand(db, brand, 'local-rules')
    const steps = log.map((r, i) => ({
      key: String(i),
      label: r.step,
      detail: r.error || r.status,
      at: r.at || started,
      status: r.status === 'done' ? 'done' : 'skipped'
    }))
    transaction(db, () => {
      db.prepare('UPDATE briefing_runs SET status=? WHERE id=?').run(status, run)
      db.prepare(
        'UPDATE playbook_runs SET status=?,finished_at=?,summary=?,steps_json=? WHERE id=?'
      ).run(status, Date.now(), message, JSON.stringify(steps), run)
      db.prepare(
        'UPDATE operator_playbooks SET last_status=?,last_summary=?,last_run_at=? WHERE id=?'
      ).run(status, message, Date.now(), playbook)
    })
    c.changed()
    return summary(c, brand)
  }
  return {
    due: async (c: Context, plan: Plan) => execute(c, plan, localClock(Date.now(), plan.zone).day),
    ops: {
      'briefing.status': operation(z.strictObject(scope), (c, a) => summary(c, a.brand)),
      'briefing.stop': operation(z.strictObject({ ...scope, id }), (c, a) => {
        requireThat(
          c.db
            .prepare(
              "UPDATE briefing_runs SET status='stopping' WHERE id=? AND brand=? AND status='running'"
            )
            .run(a.id, a.brand).changes,
          'stale'
        )
        c.queue.cancel('account-sync:' + a.id)
        c.queue.cancel('posts-sync:' + a.id)
        return true
      }),
      'briefing.disable': operation(z.strictObject(scope), (c, a) => {
        transaction(c.db, () => {
          c.db.prepare('DELETE FROM briefing_plans WHERE brand=?').run(a.brand)
          c.db
            .prepare(
              "UPDATE operator_playbooks SET enabled=0 WHERE brand=? AND template_key='morning-briefing'"
            )
            .run(a.brand)
        })
        c.changed()
        return true
      }),
      'briefing.configure': operation(
        input.extend({ runNow: z.boolean() }),
        async (c, a) => {
          requireThat(a.runNow === !a.time, 'invalid')
          requireThat(new Set(a.accounts).size === a.accounts.length)
          requireThat(!a.time || pref(c.db, 'tray_mode') === '1', 'denied')
          try {
            localClock(Date.now(), a.zone)
          } catch {
            throw new Issue('invalid')
          }
          const pb = c.db
            .prepare(
              "SELECT id FROM operator_playbooks WHERE brand=? AND template_key='morning-briefing'"
            )
            .get(a.brand)
          requireThat(pb, 'stale')
          const prior = c.db
            .prepare('SELECT revision FROM briefing_plans WHERE brand=?')
            .get(a.brand)?.revision
          const approved = await services.approve(
            c,
            a.brand,
            a.accounts,
            a.engine,
            a.profiles,
            a.time,
            a.zone
          )
          const plan = {
            brand: a.brand,
            playbook: String(pb.id),
            engine: a.engine,
            identity: approved.identity,
            targets: JSON.stringify(approved.targets),
            revision: randomUUID(),
            time: a.time,
            zone: a.zone
          }
          c.signal.throwIfAborted()
          transaction(c.db, () => {
            requireThat(
              c.active === a.brand &&
                prior ===
                  c.db.prepare('SELECT revision FROM briefing_plans WHERE brand=?').get(a.brand)
                    ?.revision,
              'stale'
            )
            requireThat(
              !c.db
                .prepare(
                  "SELECT 1 FROM briefing_runs WHERE brand=? AND status IN ('running','stopping')"
                )
                .get(a.brand),
              'duplicate'
            )
            c.db
              .prepare('INSERT OR REPLACE INTO briefing_plans VALUES(?,?,?,?,?,?,?,?)')
              .run(
                plan.brand,
                plan.playbook,
                plan.revision,
                plan.engine,
                plan.identity,
                plan.targets,
                plan.time,
                plan.zone
              )
            c.db
              .prepare(
                'UPDATE operator_playbooks SET enabled=?,engine=?,schedule_hhmm=? WHERE brand=? AND id=?'
              )
              .run(Number(!!a.time), a.engine, a.time, a.brand, plan.playbook)
          })
          c.changed()
          return a.runNow ? execute(c, plan, null) : summary(c, a.brand)
        },
        { timeoutMs: budget + 120000 }
      ),
      'briefing.resume': operation(
        z.strictObject({ ...scope, id }),
        async (c, a) => {
          const plan = c.db.prepare('SELECT * FROM briefing_plans WHERE brand=?').get(a.brand) as
            Plan | undefined
          requireThat(plan, 'stale')
          return execute(c, plan, null, a.id)
        },
        { timeoutMs: budget }
      )
    }
  }
}
