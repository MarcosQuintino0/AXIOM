import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'
import { Worker } from 'node:worker_threads'

import {
  ingestKnowledge,
  type KnowledgeDecision,
  type KnowledgeScope,
  type KnowledgeView,
} from '../../src/context/knowledge/index.js'
import {
  type PlanEvent,
  type PlanReceipt,
  type PlanTarget,
  previewPlan,
} from '../../src/context/knowledge/plans.js'
import { isRecord } from '../../src/core/shared/assertions.js'
import { digest } from '../../src/core/shared/hash.js'
import { present } from './fixtures.js'

/** Synthetic, non-blind grant used by every concurrent writer. */
export const planScope: KnowledgeScope = {
  organization: 'north',
  product: 'orders',
  version: '2.1',
  blind: false,
  asOf: '2026-01-05',
  sources: ['rules', 'decisions'],
}

/** Clock of the synthetic handoffs; every writer stays on the same UTC day. */
export const planDay = new Date('2026-01-05T10:00:00.000Z')

/** Role of one writer: a plain racer, a writer that fails before commit, or its follower. */
type WriterRole = 'race' | 'holder' | 'follower'

/** One handoff that a worker records with its own SQLite connection. */
export interface WriteRequest {
  event: PlanEvent
  now: Date
  role?: WriterRole
}

/** Settled answer of one worker. */
export type WriteOutcome =
  { status: 'fulfilled'; value: PlanReceipt } | { status: 'rejected'; message: string }

// Barrier slots: 0 counts writers at the start line, 1 marks the holder inside its
// write transaction and 2 confirms a competing recordPlan hit SQLITE_BUSY.
const workerSource = `
const { parentPort, workerData } = require('node:worker_threads')
const { module, root, scope, event, token, now, role, parties, gate } = workerData
const cells = new Int32Array(gate)
const arrive = (slot) => { Atomics.add(cells, slot, 1); Atomics.notify(cells, slot) }
const reach = (slot, count) => {
  const deadline = Date.now() + 12000
  for (let seen = Atomics.load(cells, slot); seen < count; seen = Atomics.load(cells, slot)) {
    const left = deadline - Date.now()
    if (left <= 0) throw new Error('Barrier timed out')
    Atomics.wait(cells, slot, seen, left)
  }
}
const run = async () => {
  require('node:module').createRequire(module)('tsx/cjs')
  const { recordPlan } = require(module)
  const options = { token, now: new Date(now) }
  if (role === 'holder') {
    options.verifySource = () => { arrive(1); reach(2, 1); throw new Error('source changed') }
  }
  if (role === 'follower') {
    reach(1, 1)
    let busy = false
    try {
      recordPlan(root, scope, event, options)
    } catch (error) {
      if (error.errcode !== 5 || error.code !== 'ERR_SQLITE_ERROR') throw error
      busy = true
    }
    if (!busy) throw new Error('Expected lock contention')
    arrive(2)
  } else { arrive(0); reach(0, parties) }
  return recordPlan(root, scope, event, options)
}
run().then(
  (value) => parentPort.postMessage({ status: 'fulfilled', value }),
  (error) => parentPort.postMessage({ status: 'rejected', message: String(error?.message ?? error) }),
)
`

const plansSource = fileURLToPath(new URL('../../src/context/knowledge/plans.ts', import.meta.url))

function decisionFor(rule: KnowledgeView['items'][number], revision: number): KnowledgeDecision {
  const { organization, product, asOf, version } = planScope
  return {
    ...{ id: 'fee-decision', source: 'decisions', origin: 'decisions.md', line: 3 },
    ...{ version, text: 'Reviewed fee', derivedFrom: [rule.id] },
    ...{ validFrom: asOf, validTo: '2026-01-31' },
    kind: 'decision',
    review: {
      ...{ organization, product, revision, reviewedOn: asOf, author: 'operator' },
      ...{ reviewer: 'auditor', reason: 'Checked against the contract' },
      verdict: 'confirmed',
      references: [{ id: rule.id, digest: rule.digest }],
    },
  }
}

/** Isolated store with one confirmed rule decision, the target citing it and worker cleanup. */
export function approvedTarget(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'plan-race '))
  const workers = new Set<Worker>()
  t.after(async () => {
    await Promise.all([...workers].map((worker) => worker.terminate()))
    rmSync(root, { recursive: true, force: true, maxRetries: 3 })
  })
  const fee = { id: 'fee', source: 'rules', kind: 'rule' as const, origin: 'rules.md' }
  const ruled = ingestKnowledge(root, planScope, {
    items: [{ ...fee, line: 2, version: planScope.version, text: 'Fee is 5%' }],
  })
  const rule = present(ruled.items.find((item) => item.id === 'fee'))
  const view = ingestKnowledge(root, planScope, { items: [decisionFor(rule, ruled.revision)] })
  const approved = present(view.items.find((item) => item.id === 'fee-decision'))
  const target: PlanTarget = {
    ...{ deliveryHash: digest('delivery'), session: 'sessions/producer' },
    ...{ missionHash: digest('mission'), criterion: 'CR-fee', revision: 'r1' },
    ...{ item: rule.id, decision: approved.id, ruleDigest: rule.digest },
    ...{ decisionDigest: approved.digest, knowledgeRevision: view.revision },
  }
  return { root, target, workers }
}

/** A handoff of one planned risk to the target, identified by its synthetic risk text. */
export function handoff(target: PlanTarget, risk: string, riskText: string): PlanEvent {
  return { ...target, actor: 'operator', risk, riskDigest: digest(riskText) }
}

function outcome(value: unknown): WriteOutcome {
  if (isRecord(value) && value.status === 'rejected' && typeof value.message === 'string') {
    return { status: 'rejected', message: value.message }
  }
  const answer = isRecord(value) && value.status === 'fulfilled' ? value.value : undefined
  if (isRecord(answer) && Object.keys(answer).sort().join() === 'key,receipt,recordedAt') {
    const { key, receipt, recordedAt } = answer
    if (typeof key === 'string' && typeof receipt === 'string' && typeof recordedAt === 'string') {
      return { status: 'fulfilled', value: { key, receipt, recordedAt } }
    }
  }
  throw new Error('Unexpected worker answer: ' + JSON.stringify(value))
}

function settle(worker: Worker) {
  return new Promise<WriteOutcome>((resolve, reject) => {
    worker.once('message', (value: unknown) => {
      try {
        resolve(outcome(value))
      } catch (error) {
        reject(error instanceof Error ? error : new Error(String(error)))
      }
    })
    worker.once('error', reject)
    worker.once('exit', (code) => reject(new Error('Worker exited with code ' + code)))
  })
}

/**
 * Preview every request first, then let one worker thread per request record it through
 * the TypeScript source, synchronized through a shared-memory barrier.
 */
export function recordTogether(
  fixture: ReturnType<typeof approvedTarget>,
  requests: WriteRequest[],
): Promise<WriteOutcome[]> {
  const { root, workers } = fixture
  const tokens = requests.map(({ event, now }) => previewPlan(root, planScope, event, now))
  const gate = new SharedArrayBuffer(3 * Int32Array.BYTES_PER_ELEMENT)
  const parties = requests.filter(({ role }) => role !== 'follower').length
  return Promise.all(
    requests.map(({ event, now, role = 'race' }, index) => {
      const workerData = { module: plansSource, root, scope: planScope, event, role, gate }
      const worker = new Worker(workerSource, {
        eval: true,
        execArgv: [],
        workerData: { ...workerData, parties, token: tokens[index], now: now.toISOString() },
      })
      workers.add(worker)
      return settle(worker)
    }),
  )
}
