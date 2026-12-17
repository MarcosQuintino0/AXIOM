import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

import { read } from '../../src/core/store.js'
import type { RunContext } from '../../src/core/types.js'
import { release } from '../../src/modules/release.js'
import { review } from '../../src/modules/review.js'
import { field, record } from '../support/fixtures.js'
import {
  assertCredit,
  assertNoCredit,
  cloneProject,
  confirmation,
  fixedProject,
  type Json,
  queriedStatus,
  releaseInput,
  replaceStep,
  resealReceipt,
  retestReceipt,
  rewriteArtifact,
  withPreparation,
  withVerification,
} from '../support/lifecycle-recheck.js'

interface Runs {
  setup: string
  original: string
}

interface Scenario {
  name: string
  version?: string
  queryable?: boolean
  alter: (ctx: RunContext, runs: Runs) => void
}

const statusAssertion = {
  action: 'assert',
  actual: { target: '#status' },
  operator: 'equals',
  expected: 'Salvo',
}

function comparedStep(ctx: RunContext): number {
  const step = field(record(retestReceipt(ctx).comparison), 'step')
  assert.ok(typeof step === 'number', 'Expected the compared step in the receipt')
  return step
}

function observations(result: unknown): Json[] {
  const items = field(result, 'observations')
  assert.ok(Array.isArray(items), 'Expected saved observations')
  const list: unknown[] = items
  return list.map((item) => record(item))
}

function editVerificationSteps(ctx: RunContext, edit: (steps: unknown) => unknown): void {
  const runPlanHash = rewriteArtifact(ctx, 'verification/steps.json', edit)
  resealReceipt(ctx, (receipt) => withVerification(receipt, { runPlanHash }))
}

function editVerificationResult(ctx: RunContext, edit: (result: unknown) => unknown): void {
  const resultHash = rewriteArtifact(ctx, 'verification/result.json', edit)
  resealReceipt(ctx, (receipt) => withVerification(receipt, { resultHash }))
}

function retarget(ctx: RunContext, changes: Json) {
  const step = comparedStep(ctx)
  return (steps: unknown) => replaceStep(steps, step, { ...statusAssertion, ...changes })
}

function prepend(step: Json) {
  return (steps: unknown) => {
    assert.ok(Array.isArray(steps), 'Expected saved steps')
    const items: unknown[] = steps
    return [step, ...items]
  }
}

function editTarget(side: 'baseline' | 'fixed', changes: Json) {
  return (receipt: Json): Json => ({ ...receipt, [side]: { ...record(receipt[side]), ...changes } })
}

function firstPreparation(receipt: Json): Json {
  const prepared = receipt.prepared
  assert.ok(Array.isArray(prepared), 'Expected recorded preparations')
  const items: unknown[] = prepared
  return record(items[0])
}

const savedFiles: Scenario[] = [
  {
    name: 'rejects a changed verification steps file under an untouched receipt',
    alter: (ctx) =>
      rewriteArtifact(ctx, 'verification/steps.json', retarget(ctx, { expected: 'Pendente' })),
  },
  {
    name: 'rejects a changed preparation steps file under an untouched receipt',
    alter: (ctx, { setup }) =>
      rewriteArtifact(ctx, `preparation-${setup}/steps.json`, (steps) =>
        replaceStep(steps, 3, { action: 'wait', target: '#ready' }),
      ),
  },
  {
    name: 'rejects a verification step list whose sealed plan hash was updated',
    alter: (ctx) => editVerificationSteps(ctx, retarget(ctx, { actual: { target: '#unrelated' } })),
  },
  {
    name: 'rejects a rerouted verification plan after resealing',
    alter: (ctx) =>
      editVerificationSteps(ctx, prepend({ action: 'navigate', url: 'http://127.0.0.1:9/' })),
  },
  {
    name: 'rejects a replayed plan with another expected value after resealing',
    alter: (ctx) => editVerificationSteps(ctx, retarget(ctx, { expected: 'Pendente' })),
  },
]

const results: Scenario[] = [
  {
    name: 'rejects a reported pass when the saved comparison actually fails',
    alter: (ctx) =>
      editVerificationResult(ctx, (result) => {
        const step = comparedStep(ctx)
        const entries = observations(result).map((entry) =>
          entry.step === step
            ? { ...entry, value: { ...record(entry.value), actual: 'Pendente' } }
            : entry,
        )
        return { ...record(result), observations: entries }
      }),
  },
  {
    name: 'rejects a change of setup between the start and completion receipts',
    alter: (ctx) => resealReceipt(ctx, editTarget('fixed', { setup: 'Outra preparação' })),
  },

  {
    name: 'rejects a resealed verification result with another expected value',
    alter: (ctx) =>
      editVerificationResult(ctx, (result) => {
        const step = comparedStep(ctx)
        const entries = observations(result).map((entry) =>
          entry.step === step
            ? { ...entry, value: { ...record(entry.value), expected: 'Pendente' } }
            : entry,
        )
        return { ...record(result), observations: entries }
      }),
  },
  {
    name: 'rejects a reported pass without the original comparison',
    alter: (ctx) =>
      editVerificationResult(ctx, (result) => ({
        ...record(result),
        observations: observations(result).filter(({ step }) => step !== comparedStep(ctx)),
      })),
  },
  {
    name: 'rejects the original failed result resealed as the verification',
    alter: (ctx, { original }) =>
      editVerificationResult(ctx, () => read(join(ctx.dir, original, 'result.json'))),
  },
  {
    name: 'rejects a verification status that contradicts the fixed outcome',
    alter: (ctx) =>
      resealReceipt(ctx, (receipt) => withVerification(receipt, { status: 'failed' })),
  },
  {
    name: 'rejects a resealed failed preparation result',
    alter: (ctx, { setup }) => {
      const resultHash = rewriteArtifact(ctx, `preparation-${setup}/result.json`, (result) => ({
        ...record(result),
        status: 'failed',
      }))
      resealReceipt(ctx, (receipt) => withPreparation(receipt, { resultHash }))
    },
  },
]

const mappings: Scenario[] = [
  {
    name: 'rejects a comparison moved to another assertion',
    alter: (ctx) =>
      resealReceipt(ctx, (receipt) => ({
        ...receipt,
        comparison: { ...record(receipt.comparison), step: 1 },
      })),
  },
  {
    name: 'rejects a comparison bound to another source run',
    alter: (ctx, { setup }) =>
      resealReceipt(ctx, (receipt) => {
        const comparison = record(receipt.comparison)
        const source = { ...record(comparison.source), id: setup }
        return { ...receipt, comparison: { ...comparison, source } }
      }),
  },
  {
    name: 'rejects a verification bound to the preparation run',
    alter: (ctx, { setup }) =>
      resealReceipt(ctx, (receipt) => {
        const { id, planHash } = firstPreparation(receipt)
        assert.equal(id, setup)
        return withVerification(receipt, { id, planHash })
      }),
  },
  {
    name: 'rejects a corrected target on another route',
    alter: (ctx) =>
      resealReceipt(ctx, (receipt) => {
        const url = new URL('/outra-rota', String(field(record(receipt.fixed), 'url')))
        return editTarget('fixed', { url: url.href })(receipt)
      }),
  },
]

const prerequisitesAndVersions: Scenario[] = [
  {
    name: 'rejects a receipt without the required preparation',
    alter: (ctx) =>
      resealReceipt(ctx, (receipt) => ({ ...receipt, prepared: [], prerequisites: [] })),
  },
  {
    name: 'rejects a preparation bound to the failing run',
    alter: (ctx, { original }) =>
      resealReceipt(ctx, (receipt) => withPreparation(receipt, { id: original })),
  },
  {
    name: 'rejects a corrected version equal to the defective version',
    version: 'v1',
    alter: (ctx) => resealReceipt(ctx, editTarget('fixed', { version: 'v1' })),
  },
  {
    name: 'rejects a baseline version unrelated to the investigated version',
    alter: (ctx) => resealReceipt(ctx, editTarget('baseline', { version: 'v0' })),
  },
  {
    name: 'keeps a legacy receipt without plan hashes readable without credit',
    alter: (ctx) =>
      resealReceipt(ctx, (receipt) => {
        const verification = { ...record(receipt.verification) }
        const preparation = { ...firstPreparation(receipt) }
        delete verification.runPlanHash
        delete preparation.runPlanHash
        return { ...receipt, verification, prepared: [preparation] }
      }),
  },
  {
    name: 'rejects credit after the confirmation became stale',
    queryable: false,
    alter: (ctx) => {
      review(ctx, { ...confirmation, verdict: 'refuted' })
    },
  },
]

test('rechecks approved retest proof before release, automation and suite credit', async (t) => {
  const { ctx: base, setup, original } = await fixedProject(t)
  const runs = { setup, original }
  await t.test('credits an untouched approved retest', async (st) => {
    await assertCredit(await cloneProject(st, base))
  })
  await t.test('credits a receipt resealed without changes', async (st) => {
    const ctx = await cloneProject(st, base)
    resealReceipt(ctx, (receipt) => receipt)
    await assertCredit(ctx)
  })
  const scenarios = [...savedFiles, ...results, ...mappings, ...prerequisitesAndVersions]
  for (const scenario of scenarios)
    await t.test(scenario.name, async (st) => {
      const ctx = await cloneProject(st, base)
      scenario.alter(ctx, runs)
      if (scenario.queryable !== false) assert.equal(await queriedStatus(ctx), 'fixed')
      await assertNoCredit(ctx, scenario.version, scenario.queryable === false)
    })
  await t.test('rejects release notes for a version without a retest', async (st) => {
    const ctx = await cloneProject(st, base)
    assert.throws(() => release(ctx, releaseInput('v9')), /Reteste ausente para esta versão/)
    assert.equal(existsSync(join(ctx.dir, 'release.json')), false)
  })
  await t.test(
    'keeps the sealed project creditable after local copies were altered',
    async (st) => {
      await assertCredit(await cloneProject(st, base))
    },
  )
})
