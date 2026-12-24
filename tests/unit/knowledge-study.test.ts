import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import test from 'node:test'

import { exercises } from '../../scripts/knowledge-benchmark/cases.js'
import { parseChallenge } from '../../scripts/knowledge-benchmark/challenge.js'
import { compareCase, compareSuite } from '../../scripts/knowledge-benchmark/study.js'
import { boundedContext } from '../../scripts/knowledge-transport.js'

test('the open comparison separates retrieval, observation and transport', () => {
  const report = compareSuite(exercises)
  assert.deepEqual(
    report.summary.map((row) => row.variant),
    ['default', 'V5', 'V6', 'V7', 'V8', 'V9', 'V10'],
  )
  assert.deepEqual(
    report.summary.map((row) => row.complete5),
    [6, 9, 10, 11, 11, 11, 11],
  )
  assert.deepEqual(
    report.summary.map((row) => row.observed),
    [0, 0, 0, 0, 0, 12, 12],
  )
  assert.ok(
    report.summary.every((r) => r.noEvidence === 1 && r.noHitsWhenAbsent === 1 && r.lost === 0),
  )
  const [, , , , terms, observed, compact] = report.summary
  assert.ok(terms && observed && compact)
  assert.equal(terms.bytes, observed.bytes)
  assert.equal(terms.chars, compact.chars)
  assert.ok(compact.bytes < observed.bytes)
  const controversial = report.observations.find((o) => o.id === '11')
  assert.ok(controversial?.rows.every((row) => row.action === 'review-refutation'))
})

const synonyms = {
  category: 'synonym',
  query: 'Desfazer pagamentos',
  observed: 'A operação demorou quatro dias.',
  lines: ['A devolução deve ocorrer em três dias.', 'Os feriados suspendem os envios.'],
  glossary: [
    ['desfazer pagamento', 'estorno'],
    ['estorno', 'devolução'],
  ],
  required: [1],
  expected: 'defect',
}

test('operator packets are separate from the answer key and keep both glossary citations', () => {
  const [exercise] = parseChallenge([synonyms])
  assert.ok(exercise)
  const seen: string[] = []
  let full = ''
  const result = compareCase(exercise, 4, (variant, packet) => {
    seen.push(variant)
    assert.doesNotMatch(JSON.stringify(packet), /"required"|"expected"|"observed"|quatro dias/)
    if (variant === 'V8' && 'context' in packet) full = packet.context
    if (variant === 'V10') {
      assert.ok(!('context' in packet))
      assert.equal(boundedContext(packet), full)
      const first = packet.hits[0]
      assert.ok(first?.terms)
      assert.deepEqual(
        first.terms.map((entry) => entry.line),
        [1, 2],
      )
      assert.ok(
        first.terms.every((entry) => entry.source === 'glossary' && entry.digest.length === 64),
      )
    }
  })
  assert.equal(seen[0], 'V8')
  assert.equal(result.rows.find((r) => r.variant === 'V8')?.complete5, true)
  assert.equal(result.rows.find((r) => r.variant === 'V5')?.complete5, false)
})

test('external mode takes a synthetic suite on stdin and never echoes the input on errors', () => {
  const run = (input: string, ...flags: string[]) =>
    spawnSync(
      process.execPath,
      ['--import', 'tsx', 'scripts/knowledge-benchmark/index.ts', ...flags],
      { encoding: 'utf8', input },
    )
  const ok = run(JSON.stringify([synonyms]), '--study', '--external')
  assert.equal(ok.status, 0, ok.stderr)
  assert.match(ok.stdout, /knowledge-comparison/)
  assert.doesNotMatch(ok.stdout, /devolução|glossary|pagamentos/)
  for (const flags of [['--external'], ['--study', '--external'], ['--study', '--continuation']]) {
    const bad = run('private-canary', ...flags)
    assert.equal(bad.status, 1)
    assert.doesNotMatch(bad.stderr + bad.stdout, /private-canary/)
  }
})
