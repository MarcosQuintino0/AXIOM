import assert from 'node:assert/strict'
import test from 'node:test'

import { runSentinel, summarizeSentinel } from '../../scripts/knowledge-benchmark/sentinel.js'
import {
  fourSources,
  retrievalCases,
  type SentinelCase,
} from '../../scripts/knowledge-benchmark/sentinel-cases.js'
import {
  inWorkspace,
  meets,
  openCase,
  passesRetrieval,
} from '../../scripts/knowledge-benchmark/sentinel-checks.js'
import { taskContext } from '../../src/modules/knowledge/task.js'

/** Written out in full, so removing or renaming a case requires an explicit change here. */
const expectedIds = [
  'proof-from-two-sources',
  'proof-from-three-sources',
  'proof-from-four-sources',
  'exception-on-the-next-line',
  'definition-of-a-used-term',
  'direct-query',
  'declared-synonym',
  'declared-synonym-in-two-steps',
  'undeclared-synonym',
  'absent-evidence',
  'ungranted-source',
  'granted-source-outside-the-catalog',
  'other-version',
  'other-organization',
  'only-expired-evidence',
  'expired-source-remains-a-caveat',
  'observation-is-not-an-expectation',
  'rival-claims-stay-unresolved',
  'whole-citations-within-budget',
  'budget-too-small-is-reported',
  'direct-refutation-survives-the-limit',
  'refuted-summary-keeps-the-rule',
  'compact-reader-is-faithful',
  'compact-reader-refuses-conflicts',
  'open-cases-by-default',
  'open-cases-with-continuation',
]

/** Replace one line of the queried product version and keep every other line in place. */
function withoutLine(entry: SentinelCase, reference: string): SentinelCase {
  const sources = entry.sources.map((source) => {
    if (source.organization || source.version) return source
    const lines = source.lines.map((text, index) =>
      `${source.id}:${index + 1}` === reference ? 'Texto neutro.' : text,
    )
    return { ...source, lines }
  })
  return { ...entry, sources }
}

/** Add a line that answers the query, with enough budget to deliver it. */
function withAnswer(entry: SentinelCase): SentinelCase {
  const probe = { id: 'probe', kind: 'rule' as const, lines: [entry.queries[0]] }
  return { ...entry, options: {}, sources: [...entry.sources, probe] }
}

test('the whole battery passes and none of its cases can disappear silently', () => {
  const { protocol, totals, interrupted, rows } = runSentinel()
  assert.equal(protocol, 'knowledge-sentinel/1')
  assert.deepEqual(interrupted, [])
  assert.deepEqual(
    rows.filter(({ passed }) => !passed).map(({ id }) => id),
    [],
  )
  assert.deepEqual(
    rows.map(({ id }) => id),
    expectedIds,
  )
  assert.deepEqual(totals, { cases: expectedIds.length, passed: expectedIds.length, failed: 0 })
})

test('losing any single required line fails its case', () => {
  for (const entry of retrievalCases)
    for (const line of entry.required)
      assert.equal(passesRetrieval(withoutLine(entry, line)), false, `${entry.id} ${line}`)
})

test('an answer where nothing is expected fails every abstention case', () => {
  const abstentions = retrievalCases.filter(({ required }) => !required.length)
  assert.ok(abstentions.length >= 4)
  for (const entry of abstentions) assert.equal(passesRetrieval(withAnswer(entry)), false, entry.id)
})

test('a changed citation, a promoted observation and a hidden omission are rejected', () => {
  inWorkspace((root) => {
    const opened = openCase(root, fourSources)
    const run = () => taskContext(opened.view, 'investigate', { text: fourSources.queries[0] })
    assert.equal(meets(fourSources, opened, run()), true)

    const altered = run()
    assert.ok(altered.hits[0])
    altered.hits[0].text += ' '
    assert.equal(meets(fourSources, opened, altered), false)

    const promoted = run()
    for (const citation of promoted.citations) citation.role = 'reference'
    assert.equal(meets(fourSources, opened, promoted), false)

    const demoted = run()
    for (const citation of demoted.citations) citation.role = 'observation'
    assert.equal(meets(fourSources, opened, demoted), false)

    const repeated = run()
    const first = repeated.citations[0]
    assert.ok(first)
    repeated.citations[1] = first
    assert.equal(meets(fourSources, opened, repeated), false)

    const incomplete = run()
    incomplete.omitted.limit = 1
    assert.equal(meets(fourSources, opened, incomplete), false)
  })
})

test('the request sets the budget even when the response reports a different ceiling', () => {
  const entry = retrievalCases.find((row) => row.options?.maxChars === 1200)
  assert.ok(entry)
  inWorkspace((root) => {
    const opened = openCase(root, entry)
    const result = taskContext(opened.view, 'investigate', {
      text: entry.queries[0],
      ...entry.options,
    })
    assert.equal(meets(entry, opened, result), true)
    assert.equal(meets(entry, opened, { ...result, maxChars: 6000 }), false)
  })
})

test('an exception fails only its own row and its message is never reported', () => {
  const report = summarizeSentinel([
    {
      id: 'broken',
      run: () => {
        throw new Error('quoted source text')
      },
    },
    { id: 'unmet', run: () => false },
    { id: 'met', run: () => true },
  ])
  assert.deepEqual(report, {
    protocol: 'knowledge-sentinel/1',
    totals: { cases: 3, passed: 1, failed: 2 },
    interrupted: ['broken'],
    rows: [
      { id: 'broken', passed: false },
      { id: 'unmet', passed: false },
      { id: 'met', passed: true },
    ],
  })
})

test('an empty or ambiguous battery is refused', () => {
  const check = { id: 'same', run: () => true }
  assert.throws(() => summarizeSentinel([]), /distinct sentinel checks/)
  assert.throws(() => summarizeSentinel([check, check]), /distinct sentinel checks/)
})
