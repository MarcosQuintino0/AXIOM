import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import { challengeCollection, parseChallenge } from '../../scripts/knowledge-benchmark/challenge.js'
import { verifyEvidence } from '../../scripts/knowledge-benchmark/measure.js'
import { readKnowledge } from '../../src/context/knowledge/index.js'
import { taskContext } from '../../src/modules/knowledge/task.js'

const base = {
  category: 'simple',
  query: 'Prazo de troca',
  observed: 'Troca aceita no quinto dia.',
  lines: ['Prazo de troca é de 7 dias.', 'O balcão abre às 8 horas.', 'Prazo de troca exige nota.'],
  required: [1],
  expected: 'correct',
}

function open(t: TestContext, patch: object) {
  const root = mkdtempSync(join(tmpdir(), 'qa-challenge-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const [exercise] = parseChallenge([{ ...base, ...patch }])
  assert.ok(exercise)
  const { scope, read } = challengeCollection(root, exercise)
  const view = read()
  const query = { text: exercise.query, continuation: true }
  const result = taskContext(view, 'investigate', query)
  verifyEvidence(exercise, view, result.hits)
  assert.doesNotMatch(
    JSON.stringify(result),
    /"(?:category|expected|required|observed|rivals|expired|foreign|X001)"/,
  )
  return { root, scope, exercise, view, result }
}

function rejects(patch: object, message: RegExp) {
  assert.throws(() => parseChallenge([{ ...base, ...patch }]), message)
}

test('records are normalized with positional IDs and without mutating the input', () => {
  const required = [3, 1]
  const parsed = parseChallenge([
    { ...base, required },
    { ...base, observed: 'Troca recusada no quinto dia.', expected: 'defect' },
  ])
  assert.deepEqual(parsed[0], { ...base, id: 'X001', required: [1, 3] })
  assert.equal(parsed[1]?.id, 'X002')
  assert.deepEqual(required, [3, 1])
})

test('the list is bounded and repeated exercises are rejected by position', () => {
  const many = (length: number) =>
    Array.from({ length }, (_, index) => ({ ...base, query: `Prazo ${index}` }))
  assert.equal(parseChallenge(many(300)).length, 300)
  for (const input of [null, {}, [], many(301)])
    assert.throws(() => parseChallenge(input), /bounded, nonempty list/)
  assert.throws(
    () => parseChallenge([base, { ...base, expected: 'defect' }]),
    /Exercise 2: Duplicate exercise/,
  )
  assert.throws(() => parseChallenge([null]), /Exercise 1: Expected an object/)
})

test('unknown, misplaced and malformed common fields are rejected', () => {
  rejects({ id: '01' }, /Invalid knowledge fields/)
  rejects({ split: 1 }, /Invalid knowledge fields/)
  rejects({ category: 'version', expired: [2], foreign: ['Outra.'] }, /Invalid knowledge fields/)
  rejects({ category: 'other' }, /Unknown category/)
  rejects({ expected: 'approved' }, /Unknown outcome/)
  rejects({ lines: [] }, /nonempty list/)
  rejects({ lines: ['Prazo.', 'Prazo.'] }, /Duplicate line/)
  rejects({ lines: ['@claim prazo=7'] }, /Declare claims/)
  for (const query of ['Prazo\nde troca', 'Prazo\tde troca', 'Prazo\u2028de troca', ' Prazo'])
    rejects({ query }, /one trimmed line/)
  rejects({ observed: 'Troca\u0000aceita' }, /sanitized/)
  for (const required of [[0], [4], [1.5], ['1']]) rejects({ required }, /Invalid line number/)
  rejects({ required: [1, 1] }, /Duplicate line number/)
})

test('the outcome must agree with the category and the required evidence', () => {
  rejects({ required: [] }, /Only a missing outcome/)
  rejects({ expected: 'missing' }, /Only a missing outcome/)
  rejects({ category: 'missing' }, /requires a missing outcome/)
  rejects({ expected: 'conflict' }, /requires a conflict category/)
})

test('each arrangement rejects impossible line roles', () => {
  const conflict = { category: 'conflict', expected: 'conflict', required: [1, 3] }
  rejects({ category: 'distributed' }, /Invalid line number/)
  rejects({ category: 'distributed', split: 3 }, /Both sources/)
  rejects({ category: 'version', expired: [] }, /at least one expired/)
  rejects({ category: 'version', expired: [1] }, /cannot be required/)
  rejects(conflict, /list of line numbers/)
  rejects({ ...conflict, rivals: [1] }, /at least two rivals/)
  rejects({ ...conflict, rivals: [1, 2] }, /must be required/)
  rejects({ ...conflict, rivals: [1, 3], expected: 'correct' }, /conflict outcome/)
  rejects({ ...conflict, rivals: [1, 3], review: true }, /cannot declare rivals/)
  rejects({ ...conflict, review: true }, /four leading lines/)
  rejects({ ...conflict, review: 'yes' }, /boolean review/)
  rejects({ category: 'isolation', foreign: [base.lines[0]] }, /distinguishable/)
})

test('a glossary needs distinct, unambiguous and storable terms', () => {
  const synonym = (glossary: unknown) => ({ category: 'synonym', glossary })
  rejects(synonym([['troca']]), /glossary pair/)
  rejects(synonym([['troca', 'Trocá']]), /two different terms/)
  rejects(synonym([['a=b', 'troca']]), /Invalid glossary term/)
  rejects(synonym([['token', 'ficha']]), /sanitized/)
  const repeated = [
    ['troca', 'permuta'],
    ['Troca', 'escambo'],
  ]
  rejects(synonym(repeated), /Duplicate glossary term/)
})

test('plain categories expose every line of one managed source', (t) => {
  for (const patch of [
    {},
    { category: 'definition' },
    { category: 'exception', lines: ['Prazo de troca é de 7 dias.', 'Exceto para livros.'] },
    { category: 'missing', required: [], expected: 'missing' },
  ]) {
    const { view, exercise } = open(t, patch)
    assert.equal(view.items.length, exercise.lines.length)
    assert.deepEqual(view.gaps, [])
  }
})

test('distributed lines keep their global numbers in two sources', (t) => {
  const { view, result } = open(t, { category: 'distributed', split: 2, required: [1, 3] })
  const placed = view.items.map(({ line, source }) => `${line}:${source}`).sort()
  assert.deepEqual(placed, ['1:manual', '2:manual', '3:annex'])
  assert.deepEqual(result.hits.map((hit) => hit.line).sort(), [1, 3])
})

test('expired lines leave the view without shifting the current ones', (t) => {
  const { view, result } = open(t, { category: 'version', required: [3], expired: [1] })
  assert.deepEqual(view.items.map((item) => item.line).sort(), [2, 3])
  assert.deepEqual(
    result.hits.map((hit) => hit.line),
    [3],
  )
  assert.deepEqual(view.gaps, [{ source: 'archive', reason: 'outside-validity' }])
  const all = open(t, {
    category: 'version',
    required: [],
    expected: 'missing',
    expired: [1, 2, 3],
  })
  assert.equal(all.result.nextAction, 'no-context')
})

test('a local synonym finds the rule and is never an ordinary hit', (t) => {
  const { result } = open(t, {
    category: 'synonym',
    query: 'Permuta',
    lines: ['Troca aceita em 7 dias.', 'O balcão abre às 8 horas.'],
    glossary: [['permuta', 'troca']],
  })
  assert.deepEqual(
    result.hits.map((hit) => [hit.line, hit.via?.relation]),
    [[1, 'equivalent']],
  )
})

test('rivals disagree through structured claims on their original lines', (t) => {
  const { view, result } = open(t, {
    category: 'conflict',
    expected: 'conflict',
    lines: [
      'Prazo de troca é de 7 dias.',
      'O balcão abre às 8 horas.',
      'Prazo de troca é de 9 dias.',
    ],
    required: [1, 3],
    rivals: [3, 1],
  })
  assert.deepEqual(
    view.conflicts.map(({ ids }) => [...ids].sort()),
    [['line-1', 'line-3']],
  )
  assert.equal(result.nextAction, 'resolve-conflict')
})

test('the review fixture keeps its verdicts and every later distractor', (t) => {
  const { view } = open(t, {
    category: 'conflict',
    lines: [
      'Prazo de troca é de 7 dias, exceto para livros.',
      'Resumo: tudo pode ser trocado em 7 dias.',
      'Parecer confirma a regra da linha 1.',
      'Outro parecer rejeita a síntese da linha 2.',
      'O balcão abre às 8 horas.',
      'A nota acompanha o produto.',
    ],
    required: [1, 3, 4],
    review: true,
  })
  const byLine = new Map(view.items.map((item) => [item.line, item]))
  assert.equal(byLine.size, 6)
  assert.equal(byLine.get(3)?.review?.verdict, 'confirmed')
  assert.equal(byLine.get(4)?.review?.verdict, 'refuted')
  assert.deepEqual(byLine.get(4)?.derivedFrom, ['summary'])
  assert.equal(byLine.get(5)?.kind, 'rule')
  assert.equal(byLine.get(6)?.kind, 'rule')
})

test('another tenant is really stored and stays out of the view', (t) => {
  const foreign = ['Prazo de troca é de 90 dias.', 'Prazo de troca dispensa nota.']
  const { root, scope, view, result } = open(t, { category: 'isolation', foreign })
  const other = readKnowledge(root, { ...scope, organization: 'elsewhere' })
  assert.deepEqual(other.items.map((item) => item.text).sort(), [...foreign].sort())
  assert.doesNotMatch(JSON.stringify([view, result]), /90 dias|dispensa|elsewhere/)
})
