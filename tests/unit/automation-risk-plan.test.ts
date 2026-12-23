import assert from 'node:assert/strict'
import { test } from 'node:test'

import { parseOperations } from '../../src/modules/automation/risk/input.js'
import { planRisk } from '../../src/modules/automation/risk/plan.js'
import { parsePrevious } from '../../src/modules/automation/risk/reuse.js'

const base = { id: 'create', method: 'POST', risk: 'high', traits: ['writes'], rules: [] }
const covered = (...families: string[]) =>
  families.map((family) => ({ family, cases: ['CASE-' + family] }))
const closed = { ...base, covered: covered('contract', 'persistence', 'rejection-no-effect') }

test('preserves methods and risk traits even in the reduced dependency context', () => {
  const remove = { ...base, id: 'drop', method: 'DELETE', traits: ['deletes'], kind: 'removal' }
  const read = { ...base, method: 'GET', traits: [], dependsOn: ['drop'] }
  const { context } = first([read, remove])
  assert.equal(context.method, 'GET')
  assert.equal(context.risk, 'high')
  assert.deepEqual(context.traits, [])
  const [dependency] = context.dependencies
  assert.ok(dependency && 'method' in dependency)
  assert.equal(dependency.method, 'DELETE')
  assert.equal(dependency.kind, 'removal')
  assert.equal(dependency.risk, 'high')
  assert.deepEqual(dependency.traits, ['deletes'])
})

test('does not erase rule or trait lists when given null', () => {
  for (const field of ['traits', 'rules', 'effects', 'exceptions', 'dependsOn']) {
    assert.throws(() => plan([{ ...closed, [field]: null }]), new RegExp(field))
  }
})
const plan = (operations: object[], previous?: object) =>
  planRisk(
    parseOperations({ schema: 1, operations }),
    previous ? parsePrevious(JSON.parse(JSON.stringify(previous))) : undefined,
  )
const first = (operations: object[], previous?: object) => {
  const [operation] = plan(operations, previous).operations
  assert.ok(operation)
  return operation
}

test('lists missing families for a write with no declared coverage', () => {
  const operation = first([base])
  assert.deepEqual(operation.gaps, [
    'family:contract',
    'family:persistence',
    'family:rejection-no-effect',
  ])
  assert.equal(operation.reuse, 'new')
})

test('changes depth with risk without inventing case quotas', () => {
  const status = (risk: string) =>
    first([{ ...base, risk, traits: ['calculation'] }]).families.find(
      (row) => row.id === 'metamorphic',
    )?.status
  assert.equal(status('low'), 'recommended')
  assert.equal(status('high'), 'missing')
})

test('contests a justification that contradicts a trait', () => {
  const notApplicable = [{ family: 'persistence', reason: 'no storage' }]
  const row = first([{ ...base, notApplicable }]).families.find((item) => item.id === 'persistence')
  assert.equal(row?.status, 'missing')
  assert.equal(row?.review, 'contested-justification')
})

test('accepts a justification for a family no trait calls for', () => {
  const notApplicable = [{ family: 'time', reason: 'no dates' }]
  const row = first([{ ...base, notApplicable }]).families.find((item) => item.id === 'time')
  assert.equal(row?.status, 'justified')
})

test('reports a required effect without proof or without its family', () => {
  const effects = [
    { id: 'audit', required: true },
    { id: 'row', required: true, proof: 'GET' },
    { id: 'optional', required: false },
  ]
  assert.deepEqual(first([{ ...closed, effects }]).gaps, ['effect:audit:proof'])
  assert.ok(first([{ ...base, effects }]).gaps.includes('effect:row:family'))
})

test('reuses an unchanged closed operation regardless of list order', () => {
  const previous = plan([closed])
  const reordered = { ...closed, covered: [...closed.covered].reverse() }
  assert.equal(first([reordered], previous).reuse, 'unchanged')
  assert.deepEqual(plan([closed]), plan([closed]))
})

test('invalidates reuse when a transitive dependency changes, including in a cycle', () => {
  const chain = [
    { ...closed, id: 'a', dependsOn: ['b'] },
    { ...closed, id: 'b', dependsOn: ['c'] },
    { ...closed, id: 'c', dependsOn: ['a'], rules: [{ code: 'R-1', revision: '1' }] },
  ]
  const previous = plan(chain)
  const changed = [chain[0], chain[1], { ...chain[2], rules: [{ code: 'R-1', revision: '2' }] }]
  const operation = first(changed as object[], previous)
  assert.equal(operation.reuse, 'review-again')
  assert.deepEqual('changed' in operation && operation.changed, ['dependency:c'])
  assert.deepEqual(
    operation.context.dependencies.map((item) => item.id),
    ['b', 'c'],
  )
})

test('never reuses an operation with an open uncertainty of its own or of a dependency', () => {
  const doubt = { ...closed, uncertainties: ['Which status?'] }
  assert.equal(first([doubt], plan([doubt])).reuse, 'review-again')
  const pair = [
    { ...closed, id: 'a', dependsOn: ['b'] },
    { ...doubt, id: 'b' },
  ]
  const operation = first(pair, plan(pair))
  assert.deepEqual('blockedBy' in operation && operation.blockedBy, ['open-dependency'])
})

test('blocks an unknown dependency and reports removed operations', () => {
  const result = plan([{ ...closed, dependsOn: ['ghost'] }], plan([{ ...closed, id: 'old' }]))
  assert.equal(result.status, 'blocked')
  assert.deepEqual(
    result.findings.map((item) => item.code),
    ['unknown-dependency', 'removed-operation'],
  )
})

test('orders the review queue by risk, then gaps', () => {
  const queue = plan([
    { ...base, id: 'low', risk: 'low' },
    { ...closed, id: 'done' },
    { ...base, id: 'open' },
  ]).queue
  assert.deepEqual(
    queue.map((item) => item.id),
    ['open', 'done', 'low'],
  )
})

test('rejects unknown fields, traits and contradictory declarations', () => {
  assert.throws(() => plan([{ ...base, extra: 1 }]), /unknown field: extra/u)
  assert.throws(() => plan([{ ...base, traits: ['magic'] }]), /must be one of/u)
  const notApplicable = [{ family: 'contract', reason: 'x' }]
  assert.throws(() => plan([{ ...closed, notApplicable }]), /repeats contract/u)
  assert.throws(() => parsePrevious({ schema: 1 }), /saved output/u)
})
