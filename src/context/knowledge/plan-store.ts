import type { DatabaseSync } from 'node:sqlite'

import { requireThat as check } from '../../core/shared/assertions.js'
import { digest } from '../../core/shared/hash.js'
import { identifier, object } from './validation.js'

/** A stored handoff keeps only digests, the risk ID and the original receipt time. */
export interface PlanRow {
  key: string
  target: string
  rule: string
  decision: string
  risk: string
  riskDigest: string
  payload: string
  receipt: string
  recordedAt: string
}

const recordFields = [
  'schema',
  'owner',
  'key',
  'target',
  'rule',
  'decision',
  'risk',
  'riskDigest',
  'payload',
  'receipt',
  'recordedAt',
]
const maxRows = 10000

/** Recognize a lowercase SHA-256 digest. */
export function isDigest(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)
}

function isTimestamp(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString() === value
  )
}

/** The receipt depends only on the stable key and the semantic payload, never on the head. */
export function receiptOf(key: string, payload: string) {
  return digest(JSON.stringify(['qa-plan-receipt', 1, key, payload]))
}

/** Legacy stores have no plan table until the first recorded handoff. */
export function hasPlanTable(db: DatabaseSync) {
  return (
    db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='plans'").get() !==
    undefined
  )
}

/** Migrate lazily, only inside a write transaction. */
export function ensurePlanTable(db: DatabaseSync) {
  db.exec(
    'CREATE TABLE IF NOT EXISTS plans (key TEXT PRIMARY KEY, target TEXT NOT NULL, rule TEXT NOT NULL, decision TEXT NOT NULL, data TEXT NOT NULL, seal TEXT NOT NULL) WITHOUT ROWID;' +
      'CREATE INDEX IF NOT EXISTS plans_target ON plans(target);',
  )
}

function digestField(raw: Record<string, unknown>, name: string) {
  const value = raw[name]
  check(isDigest(value), 'Invalid plan digest')
  return value
}

function parseData(owner: string, data: string): PlanRow {
  const raw = object(JSON.parse(data), recordFields)
  check(raw.schema === 1 && raw.owner === owner, 'Mismatched plan record')
  const { risk, recordedAt } = raw
  check(identifier(risk) && isTimestamp(recordedAt), 'Invalid plan record')
  const plan = {
    key: digestField(raw, 'key'),
    target: digestField(raw, 'target'),
    rule: digestField(raw, 'rule'),
    decision: digestField(raw, 'decision'),
    risk,
    riskDigest: digestField(raw, 'riskDigest'),
    payload: digestField(raw, 'payload'),
    receipt: digestField(raw, 'receipt'),
    recordedAt,
  }
  check(plan.receipt === receiptOf(plan.key, plan.payload), 'Inconsistent plan receipt')
  return plan
}

/** Verify the seal, the closed schema and the indexed columns of one stored row. */
function decodePlan(owner: string, row: Record<string, unknown>) {
  const { data, seal } = row
  check(typeof data === 'string' && digest(data) === seal, 'Damaged plan record')
  const plan = parseData(owner, data)
  const indexed = [plan.key, plan.target, plan.rule, plan.decision]
  const columns = [row.key, row.target, row.rule, row.decision]
  check(
    columns.every((value, index) => value === indexed[index]),
    'Inconsistent plan index',
  )
  return plan
}

/** Read one handoff by its stable key. */
export function findPlan(db: DatabaseSync, owner: string, key: string) {
  const row = db.prepare('SELECT * FROM plans WHERE key=?').get(key)
  return row ? decodePlan(owner, row) : undefined
}

/** Read the handoffs of one exact target through its index. */
export function plansFor(db: DatabaseSync, owner: string, target: string) {
  const rows = db.prepare('SELECT * FROM plans WHERE target=? LIMIT ?').all(target, maxRows + 1)
  check(rows.length <= maxRows, 'Plan record limit exceeded')
  return rows.map((row) => decodePlan(owner, row))
}

/** Seal and insert a new handoff. Existing keys are never replaced. */
export function insertPlan(db: DatabaseSync, owner: string, plan: PlanRow) {
  const count = db.prepare('SELECT COUNT(*) AS total FROM plans WHERE target=?').get(plan.target)
  check(typeof count?.total === 'number' && count.total < maxRows, 'Plan record limit exceeded')
  const data = JSON.stringify({ schema: 1, owner, ...plan })
  db.prepare('INSERT INTO plans VALUES (?,?,?,?,?,?)').run(
    plan.key,
    plan.target,
    plan.rule,
    plan.decision,
    data,
    digest(data),
  )
}

/** Remove handoffs whose rule or decision body is no longer retained by any revision. */
export function purgePlans(db: DatabaseSync, kept: ReadonlySet<string>) {
  if (!hasPlanTable(db)) return
  const remove = db.prepare('DELETE FROM plans WHERE key=?')
  for (const { key, rule, decision } of db.prepare('SELECT key,rule,decision FROM plans').all()) {
    check(isDigest(key), 'Invalid stored digest')
    const retained = [rule, decision].every((hash) => isDigest(hash) && kept.has(hash))
    if (!retained) remove.run(key)
  }
}
