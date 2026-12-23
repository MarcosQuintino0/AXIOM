import assert from 'node:assert/strict'
import { test } from 'node:test'

import { mergePlans } from '../../src/modules/automation/risk/candidates/discovery.js'
import {
  fieldsFromDiscovery,
  parseFieldPlan,
  planCandidates,
} from '../../src/modules/automation/risk/candidates/index.js'

const shape = { format: null, enumSize: null, limits: {}, review: false }
const bodyFields = [
  { ...shape, field: 'quantity', type: 'integer', required: true, limits: { maximum: 10 } },
  { ...shape, field: 'kind', type: 'string', nullable: true, enumSize: 2, enum: ['a', 'b'] },
  {
    ...shape,
    field: 'code',
    type: 'string',
    pattern: '^a$',
    enumSize: 30,
    enumTruncated: true,
    patternOmitted: 'too-long',
    limits: { maxLength: -1 },
  },
  { ...shape, field: '' },
]
const constraints = {
  parametersTruncated: true,
  pathParameters: [{ ...shape, name: 'id', location: 'path', type: 'integer', required: true }],
  operationParameters: [{ review: true }],
  body: { required: true, review: true, fields: bodyFields, fieldsTruncated: true },
}
const hint = (extra: object) => ({
  sourceId: 'code',
  line: 3,
  location: 'body',
  omitted: null,
  ambiguity: [],
  operations: [{ method: 'post', path: '/items/:id' }],
  ...extra,
})
const report = {
  operations: [
    { operation: 'POST /items/{id}', sources: [{ sourceId: 'api', constraints }] },
    { operation: 'GET /items', sources: [{ sourceId: 'code', constraints: null }] },
    { operation: 'broken', sources: [] },
  ],
  codeHints: {
    validators: [
      hint({ field: 'quantity', constraint: 'maximum', value: 20 }),
      hint({ field: 'name', constraint: 'notBlank', value: true }),
      hint({ field: 'name', constraint: 'required', value: true, ambiguity: ['two-models'] }),
      hint({ field: 'name', constraint: 'pattern', value: null, omitted: 'looks-secret' }),
      hint({ field: 'lost', constraint: 'minimum', value: 1, location: 'unknown' }),
    ],
    validatorsTruncated: true,
  },
  unavailable: ['front'],
}

test('imports discovered constraints with origin and pending review', () => {
  const plan = fieldsFromDiscovery(report)
  assert.deepEqual(
    plan.operations.map((item) => [item.id, item.endpoint]),
    [
      ['post-items-id', 'POST /items/{id}'],
      ['get-items', 'GET /items'],
    ],
  )
  const claims = plan.operations[0]?.fields ?? []
  assert.ok(claims.every((item) => item.sources.every((one) => one.authority === 'pending')))
  assert.deepEqual(claims.find((item) => item.name === 'kind')?.constraints.enum, ['a', 'b'])
  const code = claims.find((item) => item.name === 'code')
  assert.equal(code?.pending.length, 4)
  assert.equal(code?.constraints.maxLength, undefined)
  assert.equal(plan.operations[1]?.pending.length, 1)
  assert.equal(plan.pending.length, 4)
})

test('shows a conflict between the contract and the code hint', () => {
  const result = planCandidates(fieldsFromDiscovery(report))
  const ids = result.conflicts.map((item) => item.id)
  assert.ok(ids.includes('post-items-id.body.quantity.upper-limit.disagreement'))
  assert.ok(result.gaps.some((item) => item.operation === '_plan'))
  assert.equal(result.complete, false)
})

test('merges discovered claims into the declared operation of the same endpoint', () => {
  const declared = parseFieldPlan({
    schema: 1,
    operations: [
      { id: 'create', endpoint: 'POST /items/:id', fields: [] },
      { id: 'get-items', fields: [] },
    ],
  })
  const merged = mergePlans(declared, fieldsFromDiscovery(report))
  assert.deepEqual(
    merged.operations.map((item) => item.id),
    ['create', 'get-items', 'get-items-2'],
  )
  assert.ok((merged.operations[0]?.fields.length ?? 0) > 0)
})

test('rejects a value that is not a discovery report', () => {
  assert.throws(() => fieldsFromDiscovery({}), /api discover report/u)
  assert.throws(() => fieldsFromDiscovery(null), /api discover report/u)
})
