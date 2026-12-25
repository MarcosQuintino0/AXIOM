import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import test from 'node:test'

import { parseChallenge } from '../../scripts/knowledge-benchmark/challenge.js'
import { summarizeStages } from '../../scripts/knowledge-benchmark/stages.js'
import { isRecord } from '../../src/core/shared/assertions.js'

const base = {
  category: 'simple',
  query: 'Prazo de troca',
  observed: 'Troca aceita no quinto dia.',
  lines: ['Prazo de troca exige nota.', 'O balcão abre às 8 horas.', 'Cada troca gera um recibo.'],
  required: [1],
  expected: 'correct',
}

function observe(patch: object) {
  const [exercise] = parseChallenge([{ ...base, ...patch }])
  assert.ok(exercise)
  const row = summarizeStages(exercise)
  assert.equal(row.positions.used + row.positions.remaining, 5)
  assert.equal(row.chars.used + row.chars.remaining, 6000)
  assert.ok(row.positions.remaining >= 0 && row.chars.remaining >= 0)
  assert.ok(row.wireBytes > row.chars.used)
  return row
}

function flags(pool: boolean | null, leading: boolean | null, packet: boolean | null) {
  return {
    rankedPoolWithoutSupports: pool,
    leadingCandidates: leading,
    verifiedPacket: packet,
  }
}

test('direct evidence is complete in every stage', () => {
  const row = observe({ required: [1, 3] })
  assert.deepEqual(row.candidates, { direct: 2, linked: 0 })
  assert.deepEqual(row.offered, { continuations: 0, supports: 0 })
  assert.deepEqual(row.positions, { used: 2, remaining: 3 })
  assert.equal(row.evidenceLines, 2)
  assert.ok(row.chars.used > 0)
  assert.deepEqual(row.complete, flags(true, true, true))
})

test('one absent required line makes the set incomplete', () => {
  const row = observe({ required: [1, 2] })
  assert.equal(row.positions.used, 2)
  assert.deepEqual(row.complete, flags(false, false, false))
})

test('a search without results keeps the whole budget and earns no completeness', () => {
  const row = observe({ query: 'Frete expresso' })
  assert.deepEqual(row.candidates, { direct: 0, linked: 0 })
  assert.deepEqual(row.positions, { used: 0, remaining: 5 })
  assert.deepEqual(row.chars, { used: 0, remaining: 6000 })
  assert.equal(row.evidenceLines, 0)
  assert.deepEqual(row.complete, flags(false, false, false))
})

test('a missing outcome has null flags with or without delivered lines', () => {
  const missing = { category: 'missing', required: [], expected: 'missing' }
  const distracted = observe(missing)
  assert.equal(distracted.positions.used, 2)
  assert.deepEqual(distracted.complete, flags(null, null, null))
  const empty = observe({ ...missing, query: 'Frete expresso' })
  assert.equal(empty.positions.used, 0)
  assert.deepEqual(empty.complete, flags(null, null, null))
})

test('a continuation adds an evidence line without using a position', () => {
  const lines = ['Prazo de troca exige nota.', 'Exceto para livros.', 'O balcão abre às 8 horas.']
  const row = observe({ category: 'exception', lines, required: [1, 2] })
  assert.deepEqual(row.offered, { continuations: 1, supports: 0 })
  assert.deepEqual(row.positions, { used: 1, remaining: 4 })
  assert.equal(row.evidenceLines, 2)
  assert.deepEqual(row.complete, flags(false, false, true))
})

test('full positions exclude a weaker candidate that the pool contains', () => {
  const strong = Array.from({ length: 6 }, (_, index) => `Prazo de troca exige nota ${index + 1}.`)
  const row = observe({ lines: [...strong, 'Cada troca gera um recibo.'], required: [7] })
  assert.deepEqual(row.candidates, { direct: 7, linked: 0 })
  assert.deepEqual(row.positions, { used: 5, remaining: 0 })
  assert.equal(row.evidenceLines, 5)
  assert.ok(row.chars.remaining > 0)
  assert.deepEqual(row.complete, flags(true, false, false))
})

test('the character budget can exclude a leading candidate while a position is free', () => {
  const long = (start: string) => start.padEnd(999, ' palavra') + '.'
  const strong = Array.from({ length: 4 }, (_, index) => long(`Prazo de troca exige nota ${index}`))
  const row = observe({ lines: [...strong, long('Cada troca gera um recibo')], required: [5] })
  assert.equal(row.candidates.direct, 5)
  assert.deepEqual(row.positions, { used: 4, remaining: 1 })
  assert.deepEqual(row.complete, flags(true, true, false))
})

test('linked records count in the pool, while a second link arrives only as a support', () => {
  const review = {
    category: 'conflict',
    review: true,
    lines: [
      'Prazo de troca exige nota, exceto para livros.',
      'Resumo afirma que tudo pode ser devolvido.',
      'Parecer confirma a regra da linha 1.',
      'Outro parecer rejeita a síntese da linha 2.',
    ],
  }
  const linked = observe({ ...review, required: [1, 2, 3] })
  assert.deepEqual(linked.candidates, { direct: 1, linked: 2 })
  assert.deepEqual(linked.complete, flags(true, true, true))
  const supported = observe({ ...review, required: [1, 3, 4] })
  assert.deepEqual(supported.offered, { continuations: 0, supports: 1 })
  assert.equal(supported.positions.used, 4)
  assert.equal(supported.evidenceLines, 4)
  assert.deepEqual(supported.complete, flags(false, false, true))
})

test('a rival that does not match the query is a linked candidate', () => {
  const row = observe({
    category: 'conflict',
    expected: 'conflict',
    lines: ['Prazo de troca exige nota.', 'Basta mostrar o cupom.', 'O balcão abre às 8 horas.'],
    required: [1, 2],
    rivals: [1, 2],
  })
  assert.deepEqual(row.candidates, { direct: 1, linked: 1 })
  assert.deepEqual(row.complete, flags(true, true, true))
})

test('a definition chain stops after the first support', () => {
  const chain = {
    category: 'definition',
    lines: [
      'Prazo de troca dobra para cliente fiel.',
      'Cliente fiel é um comprador com selo ouro.',
      'Selo ouro é um distintivo anual.',
    ],
  }
  const first = observe({ ...chain, required: [1, 2] })
  assert.deepEqual(first.offered, { continuations: 0, supports: 1 })
  assert.equal(first.positions.used, 2)
  assert.deepEqual(first.complete, flags(false, false, true))
  assert.deepEqual(observe({ ...chain, required: [1, 2, 3] }).complete, flags(false, false, false))
})

test('a terminology chain of two hops is a direct candidate and a third hop is not', () => {
  const synonym = {
    category: 'synonym',
    query: 'Desfazer pagamentos',
    lines: ['A devolução deve ocorrer em três dias.', 'O retorno depende do gerente.'],
    glossary: [
      ['desfazer pagamento', 'estorno'],
      ['estorno', 'devolução'],
      ['devolução', 'retorno'],
    ],
  }
  const row = observe(synonym)
  assert.deepEqual(row.candidates, { direct: 1, linked: 0 })
  assert.deepEqual(row.complete, flags(true, true, true))
  assert.deepEqual(observe({ ...synonym, required: [1, 2] }).complete, flags(false, false, false))
})

test('distributed cases need a required line on each side of the split', () => {
  const parse = (patch: object) =>
    parseChallenge([{ ...base, category: 'distributed', split: 2, ...patch }])
  assert.deepEqual(parse({ required: [3, 1] })[0]?.required, [1, 3])
  assert.equal(parse({ required: [2, 3] })[0]?.split, 2)
  for (const patch of [
    { required: [1, 2] },
    { required: [3] },
    { required: [2, 3], split: 1 },
    { required: [], expected: 'missing' },
  ])
    assert.throws(() => parse(patch).map(summarizeStages), /Both sources need a required line/)
})

test('distributed evidence is complete only when both sources are found', () => {
  const distributed = { category: 'distributed', split: 2 }
  const both = observe({ ...distributed, required: [1, 3] })
  assert.deepEqual(both.complete, flags(true, true, true))
  const lines = ['Prazo de troca exige nota.', 'O balcão abre às 8 horas.', 'Livros ficam de fora.']
  const partial = observe({ ...distributed, lines, required: [1, 3] })
  assert.equal(partial.positions.used, 1)
  assert.deepEqual(partial.complete, flags(false, false, false))
})

function run(input: string, ...options: string[]) {
  return spawnSync(
    process.execPath,
    ['--import', 'tsx', 'scripts/knowledge-benchmark/index.ts', ...options],
    { encoding: 'utf8', input },
  )
}

type Leaf = 'count' | 'flag'
interface Shape {
  [key: string]: Shape | Leaf
}

/** Every field that a row may have. */
const rowShape: Shape = {
  candidates: { direct: 'count', linked: 'count' },
  offered: { continuations: 'count', supports: 'count' },
  positions: { used: 'count', remaining: 'count' },
  evidenceLines: 'count',
  chars: { used: 'count', remaining: 'count' },
  wireBytes: 'count',
  complete: {
    rankedPoolWithoutSupports: 'flag',
    leadingCandidates: 'flag',
    verifiedPacket: 'flag',
  },
}

/** Require exactly the listed keys at every level, and only counts, booleans or null as values. */
function assertShape(value: unknown, shape: Shape | Leaf) {
  if (shape === 'count') {
    assert.ok(Number.isSafeInteger(value) && Number(value) >= 0)
  } else if (shape === 'flag') {
    assert.ok(value === null || typeof value === 'boolean')
  } else {
    assert.ok(isRecord(value))
    assert.deepEqual(Object.keys(value).sort(), Object.keys(shape).sort())
    for (const [key, inner] of Object.entries(shape)) assertShape(value[key], inner)
  }
}

test('the row whitelist refuses additions and text at every level', () => {
  const row = observe({})
  assertShape(row, rowShape)
  for (const leak of [
    { ...row, line: 1 },
    { ...row, evidenceLines: 'X001' },
    { ...row, evidenceLines: [1] },
    { ...row, positions: { ...row.positions, line: 1 } },
    { ...row, complete: { ...row.complete, verifiedPacket: 'manual' } },
  ])
    assert.throws(() => {
      assertShape(leak, rowShape)
    }, assert.AssertionError)
})

test('the command prints one anonymous row per challenge', () => {
  const missing = {
    ...base,
    query: 'Atendimento sem regra',
    category: 'missing',
    required: [],
    expected: 'missing',
  }
  const { status, stdout, stderr } = run(
    JSON.stringify([base, missing]),
    '--study',
    '--external',
    '--stages',
  )
  assert.equal(status, 0, stderr)
  const rows = parseChallenge([base, missing]).map((entry) => summarizeStages(entry))
  const output: unknown = JSON.parse(stdout)
  assert.deepEqual(output, { protocol: 'knowledge-stages/1', rows })
  assert.ok(isRecord(output) && Array.isArray(output.rows))
  for (const row of output.rows) assertShape(row, rowShape)
  assert.doesNotMatch(stdout, /X00|"id"|required|category|manual|troca/i)
})

test('the command rejects incompatible options and never echoes its input', () => {
  const valid = JSON.stringify([base])
  for (const options of [
    ['--stages'],
    ['--stages', '--study'],
    ['--stages', '--external'],
    ['--stages', '--study', '--external', '--diagnose'],
    ['--stages', '--study', '--external', '--continuation'],
  ]) {
    const { status, stdout } = run(valid, ...options)
    assert.equal(status, 1, options.join(' '))
    assert.equal(stdout, '')
  }
  const bad = run('private-canary', '--stages', '--study', '--external')
  assert.equal(bad.status, 1)
  assert.doesNotMatch(bad.stdout + bad.stderr, /private-canary/)
})
