import assert from 'node:assert/strict'
import { join } from 'node:path'
import type { TestContext } from 'node:test'

import { main } from '../../src/cli.js'
import type { ExperimentResult } from '../../src/contracts/planning.js'
import type { Binding, Delivery, Observation } from '../../src/contracts/product-map.js'
import { save } from '../../src/core/persistence/json.js'
import type { SessionAssertionReference } from '../../src/modules/product-map/evidence/session.js'
import {
  approveKnowledge,
  delivery,
  expectedTotal,
  knowledgeScope,
  sessionFixture,
  temporary,
  testPlan,
} from './product-map-evidence.js'

/** Answer printed by `product-map criterion`. */
export interface CriterionAnswer {
  schema: 1
  status: 'found' | 'unavailable'
  delivery?: Delivery
  criterion?: string
  revision?: string
  layer?: string
  authority?: string
  knowledge?: { item: string; decision: string; digest: string; asOf: string; revision: number }
  covered?: boolean
  execution?: string
  proofs?: { binding: string; run: string; outcome: string }[]
}

/** Closed request accepted by `product-map criterion`. */
export interface CriterionRequest {
  schema: number
  blind: boolean
  delivery: Delivery
  criterion: string
  revision: string
  scopeFile: string
}

/** Strings that must never appear in a criterion answer. */
export const privateDetails = [
  expectedTotal,
  'helena',
  'marina',
  'anita',
  'receipt',
  'grant.json',
  'rule.md',
  'Save cart total',
  'Saved cart total equals 18',
  'Matches the accepted checkout requirements',
]

/**
 * Workspace holding an approved knowledge store, a sealed session folder and a reviewed map
 * whose single criterion cites both.
 */
export async function criterionWorkspace(t: TestContext) {
  const root = temporary(t, 'product-map-criterion-')
  const knowledge = approveKnowledge(root)
  const session = await sessionFixture(t, { mapDelivery: delivery }, join(root, 'receipt'))
  save(join(root, 'grant.json'), knowledgeScope)
  const criterion = {
    id: 'saved-total',
    revision: 'r1',
    source: 'policy',
    expected: expectedTotal,
    module: 'Cart',
    area: 'Save',
    layer: 'backend',
    mode: 'automated',
    authority: 'candidate',
    risk: 'high',
  }
  const map = {
    schema: 1,
    delivery,
    criteria: [criterion] as Record<string, unknown>[],
    bindings: [] as Binding[],
    observations: [] as Observation[],
    knowledge: {
      scopeFile: 'grant.json',
      references: [{ criterion: criterion.id, ...knowledge.reference }],
    } as Record<string, unknown> | undefined,
    sessions: [] as Record<string, unknown>[],
  }
  const request: CriterionRequest = {
    schema: 1,
    blind: false,
    delivery,
    criterion: criterion.id,
    revision: criterion.revision,
    scopeFile: 'grant.json',
  }
  /** Record a mocked experiment and grant the map exactly its sealed links. */
  const record = async (response: ExperimentResult) => {
    const result = await session.run(testPlan, [2], response)
    map.bindings = [result.binding]
    return result
  }
  const grant = (scope: { session: string; missionHash: string }, links: object[]) => {
    const { session: id, missionHash } = scope
    map.sessions = [{ path: 'receipt', session: id, missionHash, links }]
  }
  /** Write the map and the request, then run the read-only CLI query. */
  const query = (changes: Record<string, unknown> = {}) => {
    save(join(root, 'map.json'), map)
    save(join(root, 'request.json'), { ...request, ...changes })
    return main<CriterionAnswer>(root, ['product-map', 'criterion', 'map.json', 'request.json'])
  }
  return { root, knowledge, session, criterion, map, request, record, grant, query }
}

/** Expected sealed proof for a run reference. */
export function proof(scope: { session: string }, ref: SessionAssertionReference, outcome: string) {
  return { binding: ref.binding, run: scope.session + '/' + ref.run + '#' + ref.step, outcome }
}

/** An answer never exposes reviewers, raw statements, paths or test names. */
export function assertPrivate(answer: CriterionAnswer, root: string) {
  const text = JSON.stringify(answer)
  for (const detail of [...privateDetails, root, root.replaceAll('\\', '\\\\')])
    assert.ok(!text.includes(detail), 'Answer leaked ' + detail)
}

/** Coverage, execution and proofs of an answer, in that order. */
export function evidenceOf(answer: CriterionAnswer) {
  return [answer.covered, answer.execution, answer.proofs]
}

/** The state reported when no qualifying sealed evidence exists. */
export const noEvidence = [false, 'not-run', []]

/** Neither a pass nor a coverage claim may come from the answer. */
export function assertNoPass(answer: CriterionAnswer) {
  assert.equal(answer.status, 'found')
  assert.equal(answer.covered, false)
  assert.notEqual(answer.execution, 'passed')
  assert.ok(answer.proofs?.every(({ outcome }) => outcome === 'inconclusive'))
}
