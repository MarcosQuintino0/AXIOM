import assert from 'node:assert/strict'
import test from 'node:test'

import { exercises } from '../../scripts/knowledge-benchmark/cases.js'
import { compareHistory } from '../../scripts/knowledge-benchmark/history.js'
import { compareSuite } from '../../scripts/knowledge-benchmark/study.js'

type Study = ReturnType<typeof compareSuite>

const protocol = 'knowledge-history/1'
const canary = 'private canary'
const firstRevision = 'a'.repeat(40)
const secondRevision = 'b'.repeat(40)

// Two eligible cases, then one whose only source has expired and leaves a gap.
const cases = exercises.filter(({ id }) => ['01', '02', '10'].includes(id))
const study = compareSuite(cases)
const unchanged = {
  protocol,
  cases: 3,
  gaps: 1,
  total: 2,
  before: 2,
  after: 2,
  gains: 0,
  losses: 0,
  regressed: false,
}

function envelope(before: unknown, after: unknown) {
  return {
    protocol,
    baseline: { revision: firstRevision, study: before },
    candidate: { revision: secondRevision, study: after },
  }
}

const input = envelope(study, study)

function edited(edit: (copy: Study) => void) {
  const copy = structuredClone(study)
  edit(copy)
  return copy
}

function rowsOf(report: Study, index = 0) {
  const observation = report.observations[index]
  assert.ok(observation)
  return observation.rows
}

/** Lose part of the first case from V8 on and keep the native summary consistent. */
const reduced = edited((copy) => {
  for (const row of rowsOf(copy).slice(4))
    Object.assign(row, { complete3: false, complete5: false })
  for (const row of copy.summary.slice(4)) row.complete5 -= 1
  const terms = copy.summary[4]
  assert.ok(terms)
  terms.lost += 1
})

/** Refuse with one exact fixed message, so no part of the input can leak through it. */
function assertRefused(value: unknown, message: string) {
  assert.throws(() => compareHistory(value), { name: 'Error', message })
}

/** Refuse the same study on either side. */
function assertStudyRefused(bad: unknown, message: string) {
  assertRefused(envelope(bad, study), message)
  assertRefused(envelope(study, bad), message)
}

test('two equal native studies have no regression and count the gap apart', () => {
  assert.deepEqual(compareHistory(input), unchanged)
  assert.deepEqual(compareHistory(JSON.parse(JSON.stringify(input))), unchanged)
})

test('lost evidence is a regression and the opposite direction is a gain', () => {
  assert.deepEqual(compareHistory(envelope(study, reduced)), {
    ...unchanged,
    after: 1,
    losses: 1,
    regressed: true,
  })
  assert.deepEqual(compareHistory(envelope(reduced, study)), { ...unchanged, before: 1, gains: 1 })
})

test('a gap that starts to return lines is neither a gain nor a loss', () => {
  const noisy = edited((copy) => {
    for (const row of rowsOf(copy, 2).slice(4))
      Object.assign(row, { lines: 1, outside: 1, empty: false })
    for (const row of copy.summary.slice(4)) {
      row.lines += 1
      row.outside += 1
      row.noHitsWhenAbsent -= 1
    }
  })
  assert.deepEqual(compareHistory(envelope(study, noisy)), unchanged)
})

test('a study with only gaps has nothing to compare', () => {
  const gaps = compareSuite(cases.slice(2))
  assertRefused(envelope(gaps, gaps), 'No eligible history case')
})

test('the input needs the exact envelope', () => {
  const { candidate, ...withoutCandidate } = input
  for (const bad of [
    undefined,
    null,
    canary,
    [],
    withoutCandidate,
    { ...input, [canary]: 1 },
    { ...input, protocol: 'knowledge-history/2' },
    new Proxy(input, {
      ownKeys: () => {
        throw new Error(canary)
      },
    }),
  ])
    assertRefused(bad, 'Invalid history input')
  for (const bad of [null, study, { ...candidate, [canary]: 1 }])
    assertRefused({ ...input, candidate: bad }, 'Invalid history snapshot')
})

test('each snapshot needs a full lowercase revision', () => {
  for (const revision of [null, canary, 'a'.repeat(39), 'A'.repeat(40)])
    for (const side of ['baseline', 'candidate'])
      assertRefused({ ...input, [side]: { revision, study } }, 'Invalid regression run')
})

test('each study needs the native protocol, fields and a bounded population', () => {
  const { summary, ...withoutSummary } = study
  assert.ok(summary.length)
  for (const bad of [
    null,
    [],
    withoutSummary,
    { ...study, [canary]: 1 },
    { ...study, protocol: 'knowledge-comparison/2' },
    { ...study, observations: {} },
    { ...study, observations: [] },
    { ...study, observations: Array.from({ length: 301 }, () => study.observations[0]) },
  ])
    assertStudyRefused(bad, 'Invalid history study')
})

test('incomplete, incoherent or over budget cases are refused', () => {
  const absent = { hit1: null, hit5: null, complete3: null, complete5: null }
  const editRow = (index: number, patch: object) =>
    edited((copy) => {
      const row = rowsOf(copy)[index]
      assert.ok(row)
      Object.assign(row, patch)
    })
  const lines = rowsOf(study)[0]?.lines
  for (const bad of [
    edited((copy) => rowsOf(copy).pop()),
    edited((copy) => rowsOf(copy).reverse()),
    edited((copy) => Object.assign(copy.observations[0] ?? {}, { id: canary })),
    edited((copy) => Object.assign(copy.observations[0] ?? {}, { category: canary })),
    editRow(0, { ...absent, outside: lines }),
    editRow(0, { hit1: null }),
    editRow(0, { hit5: false }),
    editRow(0, { chars: 6001 }),
    editRow(0, { lines: 6, attached: 0 }),
    editRow(0, { empty: true }),
    editRow(0, { ms: -1 }),
    editRow(0, { bytes: 1.5 }),
    editRow(0, { action: canary }),
    editRow(0, { [canary]: 1 }),
    editRow(6, { variant: 'V9' }),
    editRow(6, { observed: false }),
    editRow(6, { complete3: false, complete5: false }),
  ])
    assertStudyRefused(bad, 'Invalid history case')
})

test('a repeated case is refused, including a repeated gap', () => {
  for (const index of [0, 2]) {
    const repeated = edited((copy) => {
      copy.observations.push(...copy.observations.slice(index, index + 1))
    })
    assertStudyRefused(repeated, 'Repeated history case')
  }
})

test('a summary that disagrees with the cases is refused', () => {
  const message = 'Mismatched history summary'
  assertStudyRefused({ ...study, summary: reduced.summary }, message)
  assertStudyRefused({ ...study, observations: reduced.observations }, message)
  assertStudyRefused({ ...study, summary: study.summary.slice(1) }, message)
  const extra = study.summary.map((row) => ({ ...row, [canary]: 1 }))
  assertStudyRefused({ ...study, summary: extra }, message)
})

test('both studies need the same cases, order, class and eligibility', () => {
  const ungraded = cases.map((entry) => (entry.id === '02' ? { ...entry, required: [] } : entry))
  for (const other of [
    compareSuite(cases.slice(0, 2)),
    compareSuite(ungraded),
    edited((copy) => copy.observations.reverse()),
    edited((copy) => Object.assign(copy.observations[0] ?? {}, { category: 'simple' })),
    edited((copy) => Object.assign(copy.observations[2] ?? {}, { id: '99' })),
  ])
    assertStudyRefused(other, 'Mismatched history population')
})

test('both studies need the same corpus', () => {
  assertStudyRefused({ ...study, corpus: 'e'.repeat(64) }, 'Incomparable regression runs')
  assertStudyRefused({ ...study, corpus: canary }, 'Invalid regression run')
})

test('the result has only aggregates, without revisions, corpus or cases', () => {
  const output = JSON.stringify(compareHistory(envelope(study, reduced)))
  for (const secret of [firstRevision, secondRevision, study.corpus, '"01"', 'open', 'V10'])
    assert.equal(output.includes(secret), false)
})
