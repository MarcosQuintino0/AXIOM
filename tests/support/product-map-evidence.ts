import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TestContext } from 'node:test'

import {
  ingestKnowledge,
  type KnowledgeDecision,
  type KnowledgeItem,
  type KnowledgeScope,
} from '../../src/context/knowledge/index.js'
import type { ExperimentResult, ExperimentStep } from '../../src/contracts/planning.js'
import type { Binding, Delivery } from '../../src/contracts/product-map.js'
import { read, save } from '../../src/core/persistence/json.js'
import { withRun } from '../../src/core/session/transaction.js'
import { digest } from '../../src/core/shared/hash.js'
import type { Mission, RunState } from '../../src/core/types.js'
import { coverageMap } from '../../src/modules/coverage.js'
import { experiment } from '../../src/modules/investigation.js'
import type { SessionAssertionReference } from '../../src/modules/product-map/evidence/session.js'
import { runExperiment } from '../../src/tools/browser.js'
import { present } from './fixtures.js'

/** Synthetic full delivery shared by the product map evidence tests. */
export const delivery: Delivery = {
  organization: 'north',
  product: 'cart',
  version: '2.7',
  environment: 'lab',
  profile: 'synthetic',
  components: { api: 'api-39' },
}

/** Normative statement used by the session ledger, the knowledge rule and the criterion. */
export const expectedTotal = 'Saved total is 18'

export const capture = { action: 'api', url: '/cart', saveAs: 'cart' }
export const checksTotal = {
  action: 'assert',
  operator: 'equals',
  actual: { ref: 'cart', path: ['body', 'total'] },
  expected: 18,
}
export const testPlan = [capture, checksTotal]

/** A recorded API capture observation for a mocked experiment result. */
export function captured(value: object) {
  return { action: 'api', step: 1, saveAs: 'cart', value }
}

/** A recorded equality comparison for a mocked experiment result. */
export function passed(actual: unknown, expected: unknown) {
  return { action: 'assert', step: 2, value: { operator: 'equals', actual, expected } }
}

/** A mocked experiment result whose numbered comparison checks the saved total. */
export function totalResult(total: number, extra: Partial<ExperimentResult> = {}) {
  if (total === 18) {
    const observations = [captured({ body: { total } }), passed(18, 18)]
    return { status: 'passed', observations, ...extra }
  }
  const error = { action: 'assert', step: 2, operator: 'equals', actual: total, expected: 18 }
  return { status: 'failed', observations: [captured({ body: { total } })], error, ...extra }
}

/** Temporary directory removed after the test. */
export function temporary(t: TestContext, prefix: string) {
  const root = mkdtempSync(join(tmpdir(), prefix))
  t.after(() => rmSync(root, { force: true, recursive: true, maxRetries: 3 }))
  return root
}

/** Digest of every file below a directory, used to prove that a command wrote nothing. */
export function contents(root: string) {
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => [
      join(entry.parentPath, entry.name),
      digest(readFileSync(join(entry.parentPath, entry.name))),
    ])
    .sort(([a], [b]) => String(a).localeCompare(String(b)))
}

/**
 * Build a sealed QA session folder whose runs link a numbered assertion to rule C1.
 * Pass `root` to place the session inside an existing workspace.
 */
export async function sessionFixture(
  t: TestContext,
  mission: Partial<Mission> = { mapDelivery: delivery },
  root = temporary(t, 'product-map-session-'),
  statement = expectedTotal,
) {
  mkdirSync(root, { recursive: true })
  const file = join(root, '.qa', 'state.json')
  save(join(root, 'mission.json'), {
    mode: 'explore',
    authorized: true,
    environment: 'lab',
    url: 'http://127.0.0.1:3211',
    prompt: 'Compare the saved order total',
    project: delivery.product,
    version: delivery.version,
    ...mission,
  })
  await withRun(root, 'map', (ctx) =>
    coverageMap(ctx, {
      rules: [{ statement, source: 'policy.md' }],
      hypotheses: [
        {
          statement: 'The change persists',
          alternative: 'The displayed total uses cached state',
          discriminator: 'Compare a fresh read of the order',
          rules: ['C1'],
        },
      ],
    }),
  )
  const run = async (steps: ExperimentStep[], indexes: number[], response?: ExperimentResult) => {
    const runner = response ? async () => response : runExperiment
    const { id } = await withRun(root, 'run', (ctx) => experiment(ctx, { steps }, runner))
    await withRun(root, 'map', (ctx) =>
      coverageMap(ctx, {
        links: [
          {
            hypothesis: 'Q1',
            rule: 'C1',
            run: id,
            role: 'confirmation',
            assertions: indexes,
            condition: 'Fresh order',
          },
        ],
      }),
    )
    return sealedReference(read<RunState>(file), id, indexes)
  }
  return { root, file, run }
}

function sealedReference(state: RunState, id: string, indexes: number[]) {
  const recorded = present(state.runs.find((entry) => entry.id === id))
  const link = present(state.coverage?.links.find((entry) => entry.run === id))
  const planHash = present(recorded.planHash)
  const resultHash = present(recorded.resultHash)
  const binding: Binding = {
    id: 'total-v1',
    criterion: 'saved-total',
    revision: 'r1',
    kind: 'automated',
    test: 'Save cart total',
    status: 'reviewed',
    reviewer: 'anita',
    assertion: 'Saved cart total equals 18',
    testRevision: planHash,
    sessionStep: present(indexes[0]),
  }
  const ref: SessionAssertionReference = {
    binding: binding.id,
    link: link.id,
    rule: 'C1',
    run: id,
    step: present(indexes[0]),
    planHash,
    resultHash,
  }
  const scope = { delivery, session: state.id, missionHash: state.missionHash, links: [ref] }
  return { state, binding, ref, scope }
}

/** Knowledge grant matching the synthetic delivery. */
export const knowledgeScope: KnowledgeScope = {
  organization: delivery.organization,
  product: delivery.product,
  version: delivery.version,
  asOf: '2026-07-01',
  sources: ['guide', 'rules', 'reviews', 'exceptions'],
  blind: false,
}

const guide: KnowledgeItem = {
  kind: 'document',
  id: 'guide',
  source: 'guide',
  version: delivery.version,
  origin: 'guide.md',
  line: 3,
  text: 'The saved cart total is kept after a fresh read',
}

/** Rule whose text equals the criterion expectation. */
export const totalRule: KnowledgeItem = {
  kind: 'rule',
  id: 'order-total',
  source: 'rules',
  version: delivery.version,
  origin: 'rule.md',
  line: 6,
  text: expectedTotal,
  claim: { key: 'cart-total', value: '18' },
  derivedFrom: [guide.id],
}

/** Store a rule and an independent confirmation that grants approved authority. */
export function approveKnowledge(root: string, scope = knowledgeScope) {
  const initial = ingestKnowledge(root, scope, { items: [guide, totalRule] })
  const digests = new Map(initial.items.map((item) => [item.id, item.digest]))
  const decision: KnowledgeDecision = {
    kind: 'decision',
    id: 'review-7',
    source: 'reviews',
    version: delivery.version,
    origin: 'review.md',
    line: 3,
    text: 'Confirmed saved total rule',
    derivedFrom: [totalRule.id],
    validFrom: scope.asOf,
    validTo: '2026-07-12',
    review: {
      organization: delivery.organization,
      product: delivery.product,
      reviewedOn: scope.asOf,
      revision: initial.revision,
      author: 'marina',
      reviewer: 'helena',
      verdict: 'confirmed',
      references: [totalRule.id, guide.id].map((id) => ({ id, digest: present(digests.get(id)) })),
      reason: 'Matches the accepted checkout requirements',
    },
  }
  const view = ingestKnowledge(root, scope, { items: [decision] })
  const reference = {
    item: totalRule.id,
    decision: decision.id,
    digest: present(digests.get(totalRule.id)),
  }
  return { view, decision, reference, guide }
}
