import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  type CandidatesReport,
  parseFieldPlan,
  planCandidates,
} from '../../src/modules/automation/risk/candidates/index.js'

const source = { origin: 'contract', source: 'openapi.json' }
const field = (extra: object = {}) => ({
  location: 'body',
  name: 'f',
  type: 'integer',
  required: true,
  nullable: false,
  sources: [source],
  ...extra,
})

function run(fields: object[], operation: object = {}) {
  const base = { id: 'op', persistence: { persists: false }, fields, ...operation }
  return planCandidates(parseFieldPlan({ schema: 1, operations: [base] }))
}

const find = (report: CandidatesReport, id: string) =>
  report.candidates.find((item) => item.id === 'op.body.f.' + id)

const literal = (report: CandidatesReport, id: string) => {
  const input = find(report, id)?.input
  return input?.mode === 'literal' ? input.value : input?.mode
}

const limits = (constraints: object, extra: object = {}) => run([field({ constraints, ...extra })])

const mandatory = (report: CandidatesReport, id: string) => find(report, id)?.mandatory

test('derives one change per candidate and never an expected result', () => {
  const report = limits({ minimum: 1, maximum: 10 })
  assert.equal(report.complete, true)
  assert.deepEqual(
    ['minimum.below', 'minimum.at', 'minimum.above', 'maximum.below', 'maximum.above'].map((id) =>
      literal(report, id),
    ),
    [0, 1, 2, 9, 11],
  )
  assert.equal(find(report, 'omission.absent')?.input.mode, 'absent')
  assert.equal(find(report, 'null.explicit')?.input.mode, 'null')
  assert.equal(literal(report, 'type.string'), '1')
  assert.equal(literal(report, 'falsy.zero'), 0)
  assert.ok(report.candidates.every((item) => item.expected === null && item.review === 'required'))
  assert.equal(new Set(report.candidates.map((item) => item.id)).size, report.candidates.length)
  assert.deepEqual(report, limits({ minimum: 1, maximum: 10 }))
})

test('keeps the identifier and changes the definition with the constraint', () => {
  const before = find(limits({ maximum: 10 }), 'maximum.above')
  const after = find(limits({ maximum: 11 }), 'maximum.above')
  assert.equal(before?.id, after?.id)
  assert.match(before?.definition ?? '', /^[0-9a-f]{64}$/u)
  assert.notEqual(before?.definition, after?.definition)
})

test('respects decimals, multipleOf and exclusive limits', () => {
  const number = limits({ maximum: 10.5 }, { type: 'number' })
  assert.equal(literal(number, 'maximum.below'), 10.4)
  assert.equal(literal(number, 'maximum.above'), 10.6)
  const precise = limits({ maximum: 0.3, multipleOf: 0.1 }, { type: 'number' })
  assert.equal(literal(precise, 'maximum.below'), 0.2)
  assert.equal(literal(precise, 'maximum.above'), 0.4)
  const offGrid = limits({ maximum: 12, multipleOf: 5 })
  assert.equal(find(offGrid, 'maximum.at'), undefined)
  assert.equal(literal(offGrid, 'maximum.below'), 10)
  assert.equal(literal(offGrid, 'maximum.above'), 15)
  assert.equal(literal(offGrid, 'multipleOf.off'), 1)
  const exclusive = limits({ maximum: 10, exclusiveMaximum: true, exclusiveMinimum: 1 })
  assert.equal(mandatory(exclusive, 'exclusiveMaximum.below'), true)
  assert.equal(mandatory(exclusive, 'exclusiveMaximum.above'), false)
  assert.equal(mandatory(exclusive, 'exclusiveMinimum.above'), true)
  assert.equal(find(exclusive, 'maximum.at'), undefined)
})

test('reports a gap when neighbours or an off-step value are not safe', () => {
  assert.equal(find(limits({ maximum: 1e300 }), 'maximum.review')?.status, 'gap')
  const fractional = limits({ maximum: 10, multipleOf: 2.5 })
  assert.equal(find(fractional, 'maximum.review')?.status, 'gap')
  assert.equal(find(fractional, 'multipleOf.review')?.status, 'gap')
  assert.equal(find(limits({ multipleOf: 1 }), 'multipleOf.off'), undefined)
  assert.equal(find(limits({ multipleOf: 5, maximum: 0 }), 'multipleOf.review')?.status, 'gap')
})

test('turns inverted ranges and mismatched limits into records instead of failing', () => {
  for (const constraints of [
    { minimum: 10, maximum: 1 },
    { minimum: 1, exclusiveMaximum: 1 },
  ]) {
    const report = limits(constraints)
    assert.equal(find(report, 'range.inverted')?.status, 'conflict')
    assert.equal(find(report, 'minimum.at'), undefined)
    assert.equal(report.complete, false)
    assert.ok(report.conflicts.some((item) => item.question.length > 0))
  }
  const sizes = limits({ minLength: 5, maxLength: 2 }, { type: 'string' })
  assert.equal(find(sizes, 'range.inverted')?.status, 'conflict')
  const text = limits({ minimum: 1 }, { type: 'string' })
  assert.equal(find(text, 'range.type-mismatch')?.status, 'gap')
})

test('derives lengths and item counts without building the values', () => {
  const text = limits({ minLength: 0, maxLength: 3 }, { type: 'string' })
  assert.equal(find(text, 'minLength.below'), undefined)
  assert.deepEqual(find(text, 'maxLength.above')?.input, { mode: 'length', length: 4 })
  assert.equal(literal(text, 'empty.string'), '')
  const items = limits({ minItems: 1 }, { type: 'array' })
  assert.deepEqual(find(items, 'minItems.below')?.input, { mode: 'items', count: 0 })
  assert.deepEqual(literal(items, 'empty.array'), [])
  const shaped = limits({ maxLength: 3, pattern: '^a+$' }, { type: 'string' })
  assert.equal(find(shaped, 'maxLength.at')?.status, 'gap')
  assert.equal(find(shaped, 'pattern.review')?.input.mode, 'none')
  const wrong = limits({ maxLength: 3 })
  assert.equal(find(wrong, 'maxLength.at')?.status, 'gap')
})

test('lists enum members and only refused samples of known formats', () => {
  const text = limits({ enum: ['a', 'fora-do-enum'] }, { type: 'string' })
  assert.equal(literal(text, 'enum.member-1'), 'a')
  assert.equal(literal(text, 'enum.outside'), 'fora-do-enum-x')
  assert.equal(literal(limits({ enum: [1, 2] }), 'enum.outside'), 3)
  assert.equal(literal(limits({ enum: [true] }, { type: 'boolean' }), 'enum.outside'), false)
  assert.equal(find(limits({ enum: [1, 'a'] }), 'enum.outside')?.status, 'gap')
  assert.equal(find(limits({ enum: [1, 'a'] }), 'enum.member-2')?.status, 'conflict')
  const email = limits({ format: 'email' }, { type: 'string' })
  assert.equal(literal(email, 'format.invalid'), 'sem-arroba')
  const unknown = limits({ format: 'cpf' }, { type: 'string' })
  assert.equal(find(unknown, 'format.invalid')?.status, 'gap')
  assert.equal(literal(unknown, 'format.invalid'), 'none')
})

test('asks about everything a source does not declare', () => {
  const open = field({ type: 'unknown', required: 'unknown', nullable: 'unknown', pending: ['?'] })
  const report = run([open])
  for (const id of ['omission.absent', 'null.explicit', 'type.review', 'review.pending-1'])
    assert.equal(find(report, id)?.status, 'gap', id)
  assert.equal(report.gaps.length, 4)
  assert.equal(report.complete, false)
  const untyped = limits({ minimum: 1 }, { type: 'unknown' })
  assert.equal(find(untyped, 'minimum.at')?.status, 'gap')
})

test('adapts absence, null and types to the location', () => {
  const places = ['query', 'path'].map((location) => field({ location, name: location }))
  const ids = run(places).candidates.map((item) => item.id)
  assert.ok(ids.includes('op.query.query.omission.absent'))
  assert.ok(ids.includes('op.query.query.type.string'))
  assert.ok(!ids.some((id) => id.includes('.null.')))
  assert.ok(!ids.includes('op.path.path.omission.absent'))
  const text = run([field({ location: 'query', type: 'string' })]).candidates
  assert.ok(!text.some((item) => item.technique === 'type'))
})

test('requires an explicit persistence declaration', () => {
  const persistence = (declared?: object) =>
    run([], { endpoint: 'POST /a', persistence: declared }).candidates[0]
  const silent = planCandidates(
    parseFieldPlan({ schema: 1, operations: [{ id: 'op', endpoint: 'POST /a', fields: [] }] }),
  )
  assert.equal(silent.candidates[0]?.status, 'gap')
  assert.equal(persistence({ persists: true })?.status, 'gap')
  assert.equal(persistence({ persists: true, proof: 'GET /a' })?.status, 'candidate')
  assert.equal(persistence({ persists: false }), undefined)
})

test('keeps disagreeing sources visible as conflicts', () => {
  const code = { origin: 'code', source: 'Item.java', line: 3 }
  const other = field({ constraints: { maximum: 20 }, required: false, sources: [code] })
  const report = run([field({ constraints: { maximum: 10 } }), other])
  const above = report.candidates.filter((item) => item.technique === 'maximum')
  assert.equal(above.filter((item) => item.variant === 'above').length, 2)
  assert.ok(above.every((item) => item.status === 'conflict' && item.id.includes('.alt-')))
  assert.equal(find(report, 'omission.absent')?.status, 'conflict')
  assert.equal(find(report, 'upper-limit.disagreement')?.input.mode, 'none')
  assert.ok(report.conflicts.some((item) => item.id === 'op.body.f.required.disagreement'))
  const forms = run([
    field({ constraints: { maximum: 10 } }),
    field({ constraints: { exclusiveMaximum: 10 }, sources: [code] }),
  ])
  assert.ok(find(forms, 'upper-limit.disagreement'))
  const agreeing = run([field(), field({ sources: [code] })])
  assert.equal(agreeing.conflicts.length, 0)
  assert.equal(find(agreeing, 'omission.absent')?.sources.length, 2)
})

test('rejects plans that break the format', () => {
  const invalid: [object, RegExp][] = [
    [field({ location: 'form' }), /location must be one of/u],
    [field({ required: 'yes' }), /true, false or unknown/u],
    [field({ sources: [] }), /must not be empty/u],
    [field({ extra: 1 }), /unknown field: extra/u],
    [field({ name: 'a\u0000' }), /control characters/u],
    [field({ sources: [{ ...source, line: 0 }] }), /positive integer/u],
    [field({ constraints: { multipleOf: 0 } }), /greater than zero/u],
    [field({ constraints: { minLength: -1 } }), /integer from 0/u],
    [field({ constraints: { enum: [] } }), /must not be empty/u],
    [field({ constraints: { enum: [{}] } }), /only scalars/u],
    [field({ constraints: { maximum: Infinity } }), /finite number/u],
    [field({ constraints: { exclusiveMaximum: true } }), /requires maximum/u],
  ]
  for (const [value, message] of invalid) assert.throws(() => run([value]), message)
  assert.throws(() => parseFieldPlan({ schema: 2, operations: [] }), /schema must be 1/u)
  assert.throws(() => parseFieldPlan({ schema: 1, operations: [] }), /must not be empty/u)
  const twice = { id: 'a', fields: [] }
  assert.throws(() => parseFieldPlan({ schema: 1, operations: [twice, twice] }), /repeat/u)
  assert.throws(() => run([], { id: 'a.b' }), /letters, digits/u)
  assert.throws(() => run([], { endpoint: 'post /a' }), /METHOD/u)
})

test('invalidates links when the planned literal or the endpoint changes', () => {
  const definition = (minimum: number, endpoint: string) =>
    find(run([field({ constraints: { minimum, multipleOf: 2 } })], { endpoint }), 'multipleOf.off')
      ?.definition
  const old = definition(0, 'POST /items')
  assert.ok(old)
  assert.notEqual(old, definition(10, 'POST /items'))
  assert.notEqual(old, definition(0, 'POST /other'))
})
test('does not mistake a large odd integer for an even boundary', () => {
  const report = run([field({ constraints: { maximum: 1_000_000_001, multipleOf: 2 } })])
  assert.equal(literal(report, 'maximum.below'), 1_000_000_000)
  assert.equal(find(report, 'maximum.at'), undefined)
})
