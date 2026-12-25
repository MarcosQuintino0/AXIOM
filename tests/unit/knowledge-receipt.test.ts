import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import { challengeCollection, parseChallenge } from '../../scripts/knowledge-benchmark/challenge.js'
import { diagnose, explainMissing } from '../../scripts/knowledge-benchmark/diagnose.js'
import { receive } from '../../scripts/knowledge-benchmark/receipt.js'
import { boundedContext, compactContext } from '../../scripts/knowledge-transport.js'
import { taskContext } from '../../src/modules/knowledge/task.js'

const rule = 'Prazo de troca é de 7 dias.'
const unrelated = 'O balcão abre às 8 horas.'
const base = {
  category: 'simple',
  query: 'Prazo de troca',
  observed: 'Aceita no quinto dia.',
  lines: [rule, unrelated],
  required: [1],
  expected: 'correct',
}
const exception = { category: 'exception', lines: [rule, 'Exceto para livros.'], required: [1, 2] }
const distributed = {
  category: 'distributed',
  lines: [rule, unrelated, 'Prazo de troca exige nota.'],
  split: 2,
  required: [1, 3],
}
const synonym = { category: 'synonym', query: 'Permuta', glossary: [['permuta', 'troca']] }

function parsed(patch: object) {
  const [exercise] = parseChallenge([{ ...base, ...patch }])
  assert.ok(exercise)
  return exercise
}

function open(t: TestContext, patch: object = {}) {
  const root = mkdtempSync(join(tmpdir(), 'qa-receipt-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const exercise = parsed(patch)
  const view = challengeCollection(root, exercise).read()
  const query = { text: exercise.query, continuation: true, terminology: true }
  const result = taskContext(view, 'investigate', query)
  const packet = compactContext(result)
  const [first, ...rest] = packet.hits
  assert.ok(first)
  /** Forge the first hit and a context that agrees with it, so only the view can expose it. */
  const forge = (change: object) => {
    const forged = { ...packet, hits: [{ ...first, ...change }, ...rest] }
    const context = boundedContext(forged)
    return () => receive(JSON.stringify({ ...forged, usedChars: context.length }), context, view)
  }
  return { view, result, packet, first, forge, wire: JSON.stringify(packet) }
}

test('a genuine packet yields the delivered records and the exact size', (t) => {
  const { wire, result, view, packet, forge } = open(t, exception)
  const receipt = receive(wire, result.context, view)
  assert.deepEqual(
    receipt.groups.map((group) => group.map(({ line }) => line)),
    [[1, 2]],
  )
  assert.equal(receipt.chars, boundedContext(packet).length)
  assert.doesNotThrow(forge({}))
})

test('truncated and incomplete packets are refused without quoting them', (t) => {
  const { wire, result, view, packet } = open(t, distributed)
  assert.throws(() => receive(wire.slice(0, -5), result.context, view), {
    message: 'Malformed packet',
  })
  const shorter = JSON.stringify({ ...packet, hits: packet.hits.slice(1) })
  const resized = JSON.stringify({ ...packet, usedChars: packet.usedChars - 1 })
  for (const changed of [shorter, resized])
    assert.throws(() => receive(changed, result.context, view), {
      message: 'Packet does not reproduce the context',
    })
  const foreign = JSON.stringify({ ...packet, organization: 'elsewhere' })
  assert.throws(() => receive(foreign, result.context, view), /another scope/)
})

test('a false version, source, digest, line or text is refused', (t) => {
  const { forge, first } = open(t)
  for (const change of [
    { version: '1' },
    { source: 'annex' },
    { digest: '0'.repeat(64) },
    { line: first.line + 1 },
    { text: 'Prazo de troca é de 90 dias.' },
    { id: 'fabricated' },
  ])
    assert.throws(forge(change), { message: 'Mismatched citation' })
})

test('fabricated continuations, supports and relations are refused', (t) => {
  const { forge, first } = open(t, exception)
  assert.ok(first.continuation)
  const { continuation } = first
  assert.throws(forge({ continuation: { ...continuation, text: rule } }), /Mismatched citation/)
  assert.throws(forge({ via: { ...continuation, source: 'annex' } }), /Mismatched citation/)
  assert.throws(forge({ support: { relation: 'review', anchor: 'absent' } }), /Detached support/)
  const split = open(t, distributed)
  const annex = split.view.items.find(({ source }) => source === 'annex')
  assert.ok(annex)
  // Whichever source ranks first, the annex line is never the next line of the same source.
  assert.throws(split.forge({ continuation: annex }), /Detached continuation/)
})

test('equal line numbers in the glossary never stand for the rule', (t) => {
  const { view, forge, first } = open(t, synonym)
  const entry = view.items.find(({ source }) => source === 'glossary')
  assert.ok(entry)
  assert.deepEqual([entry.line, first.line, first.source], [1, 1, 'manual'])
  assert.throws(forge(entry), { message: 'Glossary entry delivered as evidence' })
  assert.throws(forge({ source: 'glossary' }), /Mismatched citation/)
  assert.equal(diagnose(parsed(synonym)).complete, true)
})

test('complete rows report counts and never expose text or keys', () => {
  const row = diagnose(parsed(exception))
  assert.deepEqual(
    [row.id, row.category, row.complete, row.hit, row.missing],
    ['X001', 'exception', true, true, []],
  )
  assert.deepEqual([row.hits, row.lines, row.continuations], [1, 2, 1])
  assert.doesNotMatch(
    JSON.stringify([row, diagnose(parsed({ required: [2] }))]),
    /prazo|livros|balc|quinto|"(?:required|expected|observed|query|text)"/i,
  )
  assert.equal(diagnose(parsed(distributed)).complete, true)
})

test('a case without evidence is not graded', () => {
  const row = diagnose(parsed({ category: 'missing', required: [], expected: 'missing' }))
  assert.deepEqual([row.complete, row.hit, row.missing], [null, null, []])
})

test('an unmatched line has no candidate and an absent record is not authorized', (t) => {
  const row = diagnose(parsed({ required: [1, 2] }))
  assert.deepEqual([row.complete, row.hit], [false, true])
  assert.deepEqual(row.missing, [{ line: 2, reason: 'no-candidate' }])
  const { view, result } = open(t)
  assert.equal(explainMissing(view, base.query, result.hits)(undefined), 'not-authorized')
})

test('a weaker candidate is separated by place and by character budget', () => {
  const strong = (count: number, filler: string) =>
    Array.from({ length: count }, (_, index) => `Prazo de troca ${index + 1} ${filler}`)
  const crowded = [...strong(5, 'vale.'), 'O prazo geral vale.']
  const place = diagnose(parsed({ lines: crowded, required: [6] }))
  assert.deepEqual(place.missing, [{ line: 6, reason: 'beyond-limit' }])
  assert.deepEqual([place.hits, place.hit], [5, false])
  const filler = 'palavra '.repeat(120).trim()
  const large = [...strong(4, filler), `Prazo ${filler}`]
  const budget = diagnose(parsed({ lines: large, required: [5] }))
  assert.deepEqual(budget.missing, [{ line: 5, reason: 'budget' }])
  assert.equal(budget.hits, 4)
})

test('rival definitions are reported as ambiguous', () => {
  const lines = [
    'Prazo de troca conta do marco inicial.',
    'Marco inicial é a data de entrega.',
    'Marco inicial é a data de compra.',
  ]
  const row = diagnose(parsed({ category: 'definition', lines, required: [1, 2, 3] }))
  assert.deepEqual(row.missing, [
    { line: 2, reason: 'ambiguous' },
    { line: 3, reason: 'ambiguous' },
  ])
})

test('a complete alternative is accepted, but a partial or invalid one is not', () => {
  const exercise = parsed({ required: [2] })
  const accepted = diagnose(exercise, [[1]])
  assert.deepEqual(
    [accepted.complete, accepted.hit, accepted.alternative, accepted.missing],
    [true, true, true, []],
  )
  const partial = diagnose(exercise, [[1, 2]])
  assert.deepEqual([partial.complete, partial.hit, partial.alternative], [false, true, false])
  assert.deepEqual(partial.missing, [{ line: 2, reason: 'no-candidate' }])
  for (const set of [[], [0], [3], [1, 1], [1.5]])
    assert.throws(() => diagnose(exercise, [set]), /Invalid evidence alternative/)
  const absent = parsed({ category: 'missing', required: [], expected: 'missing' })
  assert.throws(() => diagnose(absent, [[1]]), /no alternative/)
})

test('a delivered record must be active on the date of the authorized view', (t) => {
  const { view, wire, result } = open(t)
  const items = view.items.map((item) => ({ ...item, validTo: '2025-01-01' }))
  assert.throws(() => receive(wire, result.context, { ...view, items }), /Mismatched citation/)
})

test('another delivered ID cannot legitimize an invented support relation', (t) => {
  const { forge, first } = open(t, exception)
  assert.ok(first.continuation)
  for (const relation of ['invented', 'definition', 'review'])
    assert.throws(
      forge({ support: { relation, anchor: first.continuation.id } }),
      /Detached support/,
    )
})

test('roles and extra citation fields are validated outside the bounded context', (t) => {
  const { view, packet, result, first } = open(t, exception)
  for (const altered of [
    { id: first.id, role: 'observation' },
    { id: first.id, role: 'reference', extra: 1 },
  ]) {
    const wire = JSON.stringify({ ...packet, citations: [altered] })
    assert.throws(() => receive(wire, result.context, view), /Mismatched citation list/)
  }
})
