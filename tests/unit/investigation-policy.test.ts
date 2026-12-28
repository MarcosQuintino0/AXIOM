import assert from 'node:assert/strict'
import test from 'node:test'

import {
  type Arm,
  type Checkpoint,
  type Coverage,
  type Doc,
  policy,
  type PolicyInput,
  type SequenceTest,
} from '../../scripts/lab/investigation-policy.js'

const docs: Doc[] = [
  { id: 'doc-e', title: 'Cores', text: 'Paleta azul.' },
  { id: 'doc-d', title: 'Prazo', text: 'O prazo conta em dias úteis da tabela.' },
  { id: 'doc-c', title: 'Transportadora', text: 'A transportadora informa o prazo.' },
  { id: 'doc-b', title: 'Frete', text: 'O frete segue a tabela da transportadora.' },
  { id: 'doc-a', title: 'Reembolso parcial', text: 'O reembolso parcial devolve o frete.' },
]
const coverage: Coverage[] = [
  { scenario: 'reembolso', version: 'v1', status: 'passed' },
  { scenario: 'frete', version: 'v1', status: 'failed' },
  { scenario: 'frete', version: 'v2', status: 'passed' },
  { scenario: 'prazo', version: 'v2', status: 'passed' },
  { scenario: 'prazo', version: 'v2', status: 'failed' },
]
const checkpoint: Checkpoint = {
  steps: [{ op: 'refund', amount: 10 }],
  note: 'anotação sintética',
  hypothesis: 'o frete fica fora do reembolso',
  gap: 'falta repetir com frete zero',
  observed: { total: 7 },
}
const everyArm: Arm[] = ['P', 'S', 'I', 'K', 'F', 'L', 'Q', 'M', 'T', 'H', 'R', 'U']

function open(arm: Arm, changes: Partial<PolicyInput> = {}) {
  const ticket = 'Reembolso com frete errado'
  return policy({ ticket, docs, arm, coverage, checkpoint, ...changes })
}

function ids(rows: Doc[]) {
  return rows.map(({ id }) => id)
}

test('each arm starts only with its own documents', () => {
  const expected: Partial<Record<Arm, string[]>> = {
    P: [],
    S: [],
    I: [],
    L: ['doc-a', 'doc-b', 'doc-c', 'doc-d'],
    U: ids(docs),
  }
  for (const arm of everyArm)
    assert.deepEqual(ids(open(arm).initial), expected[arm] ?? ['doc-a', 'doc-b'], arm)
})

test('resources of one arm never appear in the others', () => {
  const tests: SequenceTest[] = [{ steps: [{ op: 'refund' }], observed: { total: 1 } }]
  const extras: Partial<Record<Arm, string[]>> = { M: ['coverage'], H: ['prior'], R: ['prior'] }
  for (const arm of everyArm) {
    const result = open(arm)
    const fields = ['initial', ...(extras[arm] ?? []), 'gap', 'feedback']
    assert.deepEqual(Object.keys(result), fields, arm)
    assert.equal(result.gap('prazo').length > 0, arm === 'Q', arm)
    assert.equal(Object.keys(result.feedback(tests)).length > 0, arm === 'F', arm)
  }
})

test('documents keep their content and lose undeclared annotations', () => {
  const annotated = docs.map((doc) => ({ ...doc, answer: 'reserved' }))
  assert.deepEqual(open('U', { docs: annotated }).initial, docs)
  assert.doesNotMatch(JSON.stringify(open('K', { docs: annotated }).initial), /reserved/)
})

test('a search without matches returns nothing and a long ticket is still accepted', () => {
  assert.deepEqual(open('K', { ticket: 'inexistente' }).initial, [])
  assert.deepEqual(open('L', { ticket: 'inexistente' }).initial, [])
  assert.deepEqual(open('K', { ticket: '  ' }).initial, [])
  assert.deepEqual(ids(open('K', { ticket: 'frete '.repeat(1000) }).initial), ['doc-a', 'doc-b'])
})

test('a gap lookup returns up to two documents that were not delivered before', () => {
  const { initial, gap } = open('Q')
  assert.deepEqual(gap('  '), [])
  assert.deepEqual(ids(gap('prazo da transportadora')), ['doc-c', 'doc-d'])
  assert.deepEqual(gap('prazo da transportadora'), [])
  assert.deepEqual(ids(gap('paleta')), ['doc-e'])
  assert.deepEqual(ids(initial), ['doc-a', 'doc-b'])
})

test('the coverage map separates current results from stale ones', () => {
  assert.deepEqual(open('M').coverage, {
    version: 'v2',
    exhaustive: false,
    scenarios: [
      {
        scenario: 'reembolso',
        status: 'unknown',
        previous: { version: 'v1', status: 'passed', stale: true },
      },
      {
        scenario: 'frete',
        status: 'passed',
        previous: { version: 'v1', status: 'failed', stale: true },
      },
      { scenario: 'prazo', status: 'unknown' },
    ],
  })
})

test('the mission summary exposes counts and opaque identifiers only', () => {
  const { prior } = open('H')
  const content = JSON.stringify(prior)
  const hash = '"[a-f0-9]{64}"'
  assert.match(content, new RegExp(`"id":${hash},"session":${hash},"reportHash":${hash}`))
  assert.match(content, /"counts":\{"findings":0,"coverage":5,"runs":1,"hypotheses":1\}/)
  assert.doesNotMatch(content, /frete|reembolso|refund|anotação|total/)
  assert.deepEqual(open('H').prior, prior)
  const empty = { ...checkpoint, steps: [], hypothesis: ' ' }
  assert.match(
    JSON.stringify(open('H', { checkpoint: empty, coverage: [] }).prior),
    /"counts":\{"findings":0,"coverage":0,"runs":0,"hypotheses":0\}/,
  )
})

test('the checkpoint is delivered complete and detached from its source', () => {
  const source = structuredClone(checkpoint)
  const { prior } = open('R', { checkpoint: source })
  source.steps.push({ op: 'later' })
  assert.deepEqual(prior, checkpoint)
})

test('feedback compares valid tests by a single changed field or step', () => {
  const refund = { op: 'refund', amount: 10 }
  const larger = { op: 'refund', amount: 20 }
  const tests: SequenceTest[] = [
    { steps: [refund], observed: { total: 10 } },
    { steps: [refund], observed: { total: 99 }, invalid: true },
    { steps: [larger], observed: { total: 20 } },
    { steps: [{ op: 'close' }, refund], observed: { total: 10 } },
    { steps: [refund] },
    { steps: [refund], observed: { total: 10 } },
  ]
  assert.deepEqual(open('F').feedback(tests), {
    valid: [1, 3, 4, 6],
    contrasts: [
      { tests: [1, 3], sameObservation: false, change: { step: 1, field: 'amount' } },
      { tests: [1, 4], sameObservation: true, change: { step: 1 } },
      { tests: [3, 6], sameObservation: false, change: { step: 1, field: 'amount' } },
      { tests: [4, 6], sameObservation: true, change: { step: 1 } },
    ],
    repeats: [{ tests: [1, 6], sameObservation: true }],
    gaps: [],
  })
})

test('feedback names what is missing without judging the observations', () => {
  const { feedback } = open('F')
  const none = { valid: [], contrasts: [], repeats: [] }
  const unavailable = ['no-valid-test', 'no-single-change-contrast', 'no-repeated-sequence']
  assert.deepEqual(feedback([]), { ...none, gaps: unavailable })
  assert.deepEqual(feedback([{ steps: [], invalid: true }]), { ...none, gaps: unavailable })
  const first = { steps: [{ op: 'refund', amount: 1 }], observed: { total: 1 } }
  assert.deepEqual(
    feedback([first, { ...first, steps: [{ op: 'refund', amount: 1, fast: true }] }]),
    {
      valid: [1, 2],
      contrasts: [{ tests: [1, 2], sameObservation: true, change: { step: 1, field: 'fast' } }],
      repeats: [],
      gaps: ['no-contrast-changed-the-observation', 'no-repeated-sequence'],
    },
  )
  assert.deepEqual(feedback([first, { ...first, observed: { total: 2 } }]), {
    valid: [1, 2],
    contrasts: [],
    repeats: [{ tests: [1, 2], sameObservation: false }],
    gaps: ['no-single-change-contrast', 'repeated-sequence-changed-the-observation'],
  })
  assert.deepEqual(feedback([first, { ...first, steps: [{ op: 'close', amount: 2 }] }]), {
    valid: [1, 2],
    contrasts: [],
    repeats: [],
    gaps: ['no-single-change-contrast', 'no-repeated-sequence'],
  })
})

test('an unknown arm or a repeated document identifier is refused', () => {
  const unknown: string = 'Z'
  assert.throws(() => open(unknown as Arm), /Unknown study arm/)
  assert.throws(() => open('K', { docs: [...docs, ...docs] }), /Expected distinct documents/)
})

test('honors the product ranking and skips sources read on demand', () => {
  const productSources = ['doc-e', 'doc-a', 'doc-b']
  const selection = open('Q', { productSources })
  assert.deepEqual(ids(selection.initial), ['doc-e', 'doc-a'])
  assert.ok(!ids(selection.gap('prazo da transportadora', ['doc-c'])).includes('doc-c'))
  assert.deepEqual(open('K', { productSources: [] }).initial, [])
})
