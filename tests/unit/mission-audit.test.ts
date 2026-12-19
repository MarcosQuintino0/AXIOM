import assert from 'node:assert/strict'
import test from 'node:test'

import {
  auditBatch,
  auditSchema,
  extractVerdict,
  firstDeviation,
  type Trace,
  traceStages,
} from '../../scripts/observatory/missions/audit.js'

const expected = { batch: 'lote-sintetico', ids: ['caso-1', 'caso-2'] }

function batch(responses: unknown, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { schema: auditSchema, batch: expected.batch, responses, ...extra }
}

const valid = [
  { id: 'caso-1', response: ' aprovado ' },
  { id: 'caso-2', response: { relatorio: { veredito: 'reprovado' } } },
]

function codes(input: unknown, ids: readonly string[] = expected.ids) {
  const result = auditBatch(input, { batch: expected.batch, ids })
  assert.equal(result.status, 'blocked')
  if (result.status !== 'blocked') return []
  assert.equal(result.qaFault, false)
  assert.equal(result.batch, expected.batch)
  return result.issues.map((item) => [item.code, item.id])
}

test('auditBatch opens a well-formed batch and returns trimmed verdicts by id', () => {
  assert.deepEqual(auditBatch(batch(valid), expected), {
    status: 'ready',
    batch: expected.batch,
    verdicts: { 'caso-1': 'aprovado', 'caso-2': 'reprovado' },
  })
})

test('auditBatch keeps unusual ids as own properties', () => {
  const result = auditBatch(batch([{ id: '__proto__', response: 'ok' }]), {
    batch: expected.batch,
    ids: ['__proto__'],
  })
  assert.equal(result.status, 'ready')
  if (result.status === 'ready') assert.equal(Object.hasOwn(result.verdicts, '__proto__'), true)
})

test('auditBatch blocks a non-object or unknown version before reading responses', () => {
  assert.deepEqual(codes('texto'), [['invalid-format', null]])
  assert.deepEqual(codes([valid]), [['invalid-format', null]])
  assert.deepEqual(codes({ ...batch(valid), schema: 'qa-mission-audit/2' }), [
    ['unknown-version', null],
  ])
  assert.deepEqual(codes({ ...batch(valid), schema: 'qa-mission/1' }), [['unknown-version', null]])
})

test('auditBatch blocks identity and header mutations', () => {
  assert.deepEqual(codes({ ...batch(valid), batch: 'outro-lote' }), [['batch-mismatch', null]])
  assert.deepEqual(codes({ ...batch(valid), batch: undefined }), [['batch-mismatch', null]])
  assert.deepEqual(codes(batch(valid, { nota: 1 })), [['unexpected-field', null]])
})

test('auditBatch blocks empty, absent and malformed response lists', () => {
  assert.deepEqual(codes(batch([])), [
    ['empty-batch', null],
    ['missing-id', 'caso-1'],
    ['missing-id', 'caso-2'],
  ])
  assert.deepEqual(codes(batch([]), []), [
    ['empty-batch', null],
    ['empty-batch', null],
  ])
  assert.deepEqual(codes(batch(undefined)), [
    ['invalid-format', null],
    ['missing-id', 'caso-1'],
    ['missing-id', 'caso-2'],
  ])
})

test('auditBatch blocks invalid entries without guessing their id', () => {
  const broken = ['caso-1', { id: 7 }, { id: '  ' }, { id: 'caso-2', response: 'x', nota: 1 }]
  assert.deepEqual(codes(batch([...broken, ...valid])), [
    ['invalid-entry', null],
    ['invalid-entry', null],
    ['invalid-entry', null],
    ['invalid-entry', null],
  ])
})

test('auditBatch blocks duplicated, missing and unexpected ids', () => {
  assert.deepEqual(codes(batch([...valid, { id: 'caso-1', response: 'aprovado' }])), [
    ['duplicate-id', 'caso-1'],
  ])
  assert.deepEqual(codes(batch([valid[0]])), [['missing-id', 'caso-2']])
  assert.deepEqual(codes(batch([...valid, { id: 'caso-3', response: 'ok' }])), [
    ['unexpected-id', 'caso-3'],
  ])
  assert.deepEqual(codes(batch(valid), ['caso-1', 'caso-2', 'caso-1']), [
    ['duplicate-expected', 'caso-1'],
  ])
})

test('auditBatch blocks the whole batch when one verdict is unusable', () => {
  const mutated = [valid[0], { id: 'caso-2', response: { veredito: 'a', relatorio: {} } }]
  assert.deepEqual(codes(batch(mutated)), [['ambiguous-verdict', 'caso-2']])
  assert.deepEqual(codes(batch([valid[0], { id: 'caso-2' }])), [['missing-verdict', 'caso-2']])
})

test('extractVerdict accepts a string, veredito or relatorio.veredito one level deep', () => {
  const cases: [unknown, unknown][] = [
    ['  aprovado', { verdict: 'aprovado' }],
    [{ relatorio: { veredito: 'reprovado', motivo: 'x' } }, { verdict: 'reprovado' }],
    [undefined, { code: 'missing-verdict' }],
    [null, { code: 'missing-verdict' }],
    ['   ', { code: 'empty-verdict' }],
    [{ relatorio: { veredito: '' } }, { code: 'empty-verdict' }],
    [42, { code: 'invalid-format' }],
    [['aprovado'], { code: 'invalid-format' }],
    [{ veredito: 'aprovado' }, { verdict: 'aprovado' }],
    [{ veredito: 42 }, { code: 'invalid-format' }],
    [{ veredito: 'a', relatorio: { veredito: 'a' } }, { code: 'ambiguous-verdict' }],
    [{}, { code: 'missing-verdict' }],
    [{ relatorio: 'aprovado' }, { code: 'invalid-format' }],
    [{ relatorio: {} }, { code: 'missing-verdict' }],
    [{ relatorio: { veredito: { valor: 'aprovado' } } }, { code: 'invalid-format' }],
    [{ relatorio: { veredito: true } }, { code: 'invalid-format' }],
  ]
  for (const [response, outcome] of cases) assert.deepEqual(extractVerdict(response), outcome)
})

const control: Trace = {
  reference: 12,
  tool: 12,
  received: 12,
  indicator: 12,
  sense: 12,
  collected: 12,
}

test('firstDeviation reports an aligned chain as the control', () => {
  assert.deepEqual(firstDeviation(control), { status: 'aligned' })
  const text: Trace = { ...control, reference: 'sim', tool: 'sim', received: 'sim' }
  assert.deepEqual(firstDeviation({ ...text, indicator: 'sim', sense: 'sim', collected: 'sim' }), {
    status: 'aligned',
  })
})

test('firstDeviation locates a mutation at each link after the reference', () => {
  for (const [index, stage] of traceStages.entries()) {
    if (index === 0) continue
    const result = firstDeviation({ ...control, [stage]: 13 })
    assert.deepEqual(result, {
      status: 'deviation',
      stage,
      previous: traceStages[index - 1],
      expected: 12,
      actual: 13,
    })
  }
})

test('firstDeviation locates a disagreement between the tool and the reference', () => {
  assert.deepEqual(firstDeviation({ ...control, reference: 11 }), {
    status: 'deviation',
    stage: 'tool',
    previous: 'reference',
    expected: 11,
    actual: 12,
  })
  assert.deepEqual(firstDeviation({ ...control, sense: false, collected: false }), {
    status: 'deviation',
    stage: 'sense',
    previous: 'indicator',
    expected: 12,
    actual: false,
  })
  assert.deepEqual(firstDeviation({ ...control, tool: '12' }), {
    status: 'deviation',
    stage: 'tool',
    previous: 'reference',
    expected: 12,
    actual: '12',
  })
})

test('firstDeviation is indeterminate when data is missing before any divergence', () => {
  for (const stage of traceStages) {
    assert.deepEqual(firstDeviation({ ...control, [stage]: null }), {
      status: 'indeterminate',
      stage,
    })
    assert.deepEqual(firstDeviation({ ...control, [stage]: undefined }), {
      status: 'indeterminate',
      stage,
    })
  }
  assert.deepEqual(firstDeviation({ ...control, received: null, indicator: 99 }), {
    status: 'indeterminate',
    stage: 'received',
  })
})

test('firstDeviation keeps an earlier divergence even when later data is missing', () => {
  assert.deepEqual(firstDeviation({ ...control, tool: 0, collected: null }), {
    status: 'deviation',
    stage: 'tool',
    previous: 'reference',
    expected: 12,
    actual: 0,
  })
})
