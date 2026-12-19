import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'

import {
  buildStudy,
  type EvalCase,
  type EvalInput,
  evaluate,
  type RankAdapter,
  studySearch,
} from '../../scripts/observatory/missions/evaluation.js'
import {
  buildIndex,
  type CorpusItem,
  lexical,
  type Ranked,
  type SearchIndex,
} from '../../scripts/observatory/missions/search.js'

const SCOPE = { organization: 'org', product: 'prod', component: 'comp', version: '1' }

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

function at<T>(list: readonly T[], position: number): T {
  const entry = list[position]
  if (entry === undefined) throw new Error(`Missing entry ${position}`)
  return entry
}

function ids(list: readonly { id: string }[]): string[] {
  return list.map((entry) => entry.id)
}

function study(family = 'alpha'): EvalInput {
  const { request, corpus, cases } = buildStudy(family)
  return { request, corpus, cases, index: buildIndex(request, corpus) }
}

/** The family marker shared by every study item; the first authorized source is `<tag>-a`. */
function tagOf(input: EvalInput): string {
  return at(input.request.sources, 0).replace(/-a$/, '')
}

function studyId(input: EvalInput, suffix: string): string {
  return `${tagOf(input)}-${suffix}`
}

function itemId(position: number): string {
  return `item-${String(position).padStart(2, '0')}`
}

function lab(texts: readonly string[], cases: readonly EvalCase[]): EvalInput {
  const items: CorpusItem[] = texts.map((text, slot) => ({
    id: itemId(slot + 1),
    ...SCOPE,
    text,
    origin: 'lab',
    validFrom: '2026-01-01',
    validTo: '',
    key: '',
    value: '',
  }))
  const request = { ...SCOPE, text: 'lab', asOf: '2026-06-01', sources: ids(items) }
  const corpus = { revision: 1, revoked: [], items }
  return { request, corpus, index: buildIndex(request, corpus), cases }
}

function ladder(size: number): Ranked[] {
  return Array.from({ length: size }, (_, slot) => ({ id: itemId(slot + 1), score: size - slot }))
}

function fixed(ranking: readonly Ranked[]): RankAdapter {
  return () => ranking
}

/** Result of one query whose target is the first item and whose ranking lists every item. */
function firstResult(texts: readonly string[]) {
  const input = lab(texts, [{ query: 'q', target: itemId(1) }])
  return at(evaluate({ ...input, adapter: fixed(ladder(texts.length)) }).results, 0)
}

function receiptBody(references: readonly { id: string; text: string }[]): string {
  return JSON.stringify(references.map(({ id, text }) => [id, text]))
}

test('studySearch delivers the hit and abstains on the unanswerable question', () => {
  const input = study()
  const text = `${tagOf(input)} loyalty points expire after eighteen months without purchase`
  const body = receiptBody([{ id: studyId(input, 'hit'), text }])

  const report = studySearch('alpha')
  const delivered = at(report.results, 0)
  const abstained = at(report.results, 1)

  assert.equal(report.family, 'alpha')
  assert.equal(report.stale, false)
  assert.deepEqual(delivered.references, [{ id: studyId(input, 'hit'), text }])
  assert.deepEqual(delivered.receipt, {
    hash: sha256(body),
    bytes: Buffer.byteLength(body, 'utf8'),
    reason: 'delivered',
  })
  assert.equal(delivered.covered, true)
  assert.deepEqual(abstained.references, [])
  assert.deepEqual(abstained.receipt, { hash: sha256('[]'), bytes: 2, reason: 'low-confidence' })
  assert.deepEqual(report.metrics, {
    cases: 2,
    delivered: 1,
    abstained: 1,
    abstentionRate: 0.5,
    hitAt1: 1,
    hitAt3: 1,
    coverageAt10: 1,
    globalPrecision: 1,
  })
})

test('a new family forms a new group while the same family repeats byte for byte', () => {
  const alpha = studySearch('alpha')
  const beta = studySearch('beta')

  assert.equal(JSON.stringify(studySearch('alpha')), JSON.stringify(alpha))
  assert.notEqual(beta.fingerprint, alpha.fingerprint)
  assert.notEqual(at(beta.results, 0).receipt.hash, at(alpha.results, 0).receipt.hash)
  assert.deepEqual(beta.metrics, alpha.metrics)
  assert.equal(beta.family, 'beta')
  assert.throws(() => studySearch(''), /non-empty/)
  assert.throws(() => studySearch('   '), /non-empty/)
})

test('the adapter gets only the query and fresh copies of the eligible items', () => {
  const input = study()
  const hit = studyId(input, 'hit')
  const calls: Parameters<RankAdapter>[] = []
  const texts: string[][] = []
  const adapter: RankAdapter = (...args) => {
    calls.push(args)
    texts.push(args[1].map((item) => item.text))
    for (const item of args[1]) item.text = 'tampered'
    return [{ id: hit, score: 5 }]
  }

  const report = evaluate({ ...input, adapter })

  assert.deepEqual(
    calls.map((args) => args.length),
    [2, 2],
  )
  assert.deepEqual(
    calls.map((args) => args[0]),
    input.cases.map((entry) => entry.query),
  )
  const eligible = ['a', 'b', 'c', 'hit'].map((suffix) => studyId(input, suffix))
  assert.deepEqual(ids(at(calls, 0)[1]), eligible)
  assert.deepEqual(ids(at(calls, 1)[1]), eligible)
  assert.ok(at(texts, 1).every((text) => text !== 'tampered'))
  assert.notEqual(at(at(report.results, 0).references, 0).text, 'tampered')
})

test('ranking is stable, repeats and ineligible ids are dropped, three references at most', () => {
  const input = study()
  const a = studyId(input, 'a')
  const b = studyId(input, 'b')
  const c = studyId(input, 'c')
  const hit = studyId(input, 'hit')
  const entries: Ranked[] = [
    { id: studyId(input, 'spare'), score: 9 },
    { id: 'ghost', score: 8 },
    { id: c, score: 2 },
    { id: b, score: 2 },
    { id: hit, score: 2 },
    { id: a, score: 2 },
    { id: b, score: 1 },
    { id: a, score: Number.NaN },
    { id: c, score: -1 },
  ]

  const forward = evaluate({ ...input, adapter: fixed(entries) })
  const backward = evaluate({ ...input, adapter: fixed([...entries].reverse()) })

  assert.deepEqual(ids(at(forward.results, 0).references), [a, b, c])
  assert.deepEqual(forward.results, backward.results)
  assert.equal(at(forward.results, 0).covered, true)
  assert.equal(forward.metrics.hitAt1, 0)
  assert.equal(forward.metrics.coverageAt10, 1)
})

test('references are whole, at most three and at most 2400 serialized bytes', () => {
  const wide = 'é'.repeat(591)

  const fits = firstResult([wide, 'à'.repeat(591), 'x'])
  const crowded = firstResult(['a', 'b', 'c', 'd'])
  const exact = firstResult([
    'y'.repeat(2400 - Buffer.byteLength(receiptBody([{ id: itemId(1), text: '' }]))),
  ])

  assert.deepEqual(ids(fits.references), [itemId(1), itemId(2)])
  assert.deepEqual(
    fits.references.map((reference) => reference.text),
    [wide, 'à'.repeat(591)],
  )
  assert.equal(fits.receipt.bytes, Buffer.byteLength(receiptBody(fits.references), 'utf8'))
  assert.equal(exact.receipt.bytes, 2400)
  assert.equal(fits.receipt.hash, sha256(receiptBody(fits.references)))
  assert.deepEqual(ids(crowded.references), [itemId(1), itemId(2), itemId(3)])
  assert.equal(exact.receipt.reason, 'delivered')
})

test('an item above the character limit is neither truncated nor skipped', () => {
  const result = firstResult(['z'.repeat(2401), 'short'])

  assert.deepEqual(result.references, [])
  assert.deepEqual(result.receipt, { hash: sha256('[]'), bytes: 2, reason: 'oversized' })
  assert.equal(result.covered, true)
})

const unavailable: [string, RankAdapter][] = [
  [
    'throws',
    () => {
      throw new Error('offline')
    },
  ],
  ['returns null', () => JSON.parse('null')],
  ['returns an object instead of a list', () => JSON.parse('{"id":"x","score":2}')],
]

for (const [name, adapter] of unavailable) {
  test(`an adapter that ${name} is unavailable and every case abstains`, () => {
    const report = evaluate({ ...study(), adapter })

    assert.deepEqual(
      report.results.map((result) => result.receipt.reason),
      ['unavailable', 'unavailable'],
    )
    assert.deepEqual(report.metrics, {
      cases: 2,
      delivered: 0,
      abstained: 2,
      abstentionRate: 1,
      hitAt1: 0,
      hitAt3: 0,
      coverageAt10: 0,
      globalPrecision: null,
    })
  })
}

test('low confidence abstains and only references reaching the minimum score are delivered', () => {
  const input = study()
  const hit = studyId(input, 'hit')
  const weak = fixed([{ id: hit, score: 0.5 }])

  const abstained = at(evaluate({ ...input, adapter: weak }).results, 0)
  const atBoundary = at(evaluate({ ...input, adapter: weak, minScore: 0.5 }).results, 0)
  const mixed = fixed([
    { id: hit, score: 3 },
    { id: studyId(input, 'a'), score: 0.5 },
  ])
  const filtered = at(evaluate({ ...input, adapter: mixed }).results, 0)

  assert.equal(abstained.receipt.reason, 'low-confidence')
  assert.deepEqual(abstained.references, [])
  assert.equal(abstained.covered, true)
  assert.deepEqual(ids(atBoundary.references), [hit])
  assert.deepEqual(ids(filtered.references), [hit])
})

test('metrics separate delivered, covered and excerpt precision, negatives included', () => {
  const texts = Array.from({ length: 12 }, (_, slot) => `text ${slot + 1}`)
  const cases: EvalCase[] = [
    { query: 'first', target: itemId(1) },
    { query: 'second', target: itemId(2) },
    { query: 'deep', target: itemId(12) },
    { query: 'rank10', target: itemId(10) },
    { query: 'false-positive', target: null },
    { query: 'right-abstention', target: null },
    { query: 'missed', target: itemId(3) },
  ]
  const two: Ranked[] = [
    { id: itemId(1), score: 5 },
    { id: itemId(2), score: 4 },
  ]
  const rankings = new Map<string, readonly Ranked[]>([
    ['first', two],
    ['second', two],
    ['deep', ladder(12)],
    ['rank10', ladder(12)],
    ['false-positive', [{ id: itemId(1), score: 5 }]],
  ])
  const adapter: RankAdapter = (query) => rankings.get(query) ?? []

  const report = evaluate({ ...lab(texts, cases), adapter })

  assert.deepEqual(
    report.results.map((result) => result.receipt.reason),
    [...Array<string>(5).fill('delivered'), 'low-confidence', 'low-confidence'],
  )
  assert.deepEqual(
    report.results.map((result) => result.covered),
    [true, true, false, true, false, false, false],
  )
  assert.deepEqual(report.metrics, {
    cases: 7,
    delivered: 5,
    abstained: 2,
    abstentionRate: 0.285714,
    hitAt1: 0.2,
    hitAt3: 0.4,
    coverageAt10: 0.6,
    globalPrecision: 0.181818,
  })
})

test('malformed cases are rejected before any ranking', () => {
  const input = study()
  const malformed = ['[{"query":1,"target":null}]', '[{"query":"q"}]', '[null]', '{}']

  for (const json of malformed) {
    const cases: EvalCase[] = JSON.parse(json)
    assert.throws(() => evaluate({ ...input, cases }), /query and a target/)
  }
})

test('a restored index is revalidated and a later revocation makes it obsolete', () => {
  const input = study()
  const hit = studyId(input, 'hit')
  const restored: SearchIndex = JSON.parse(JSON.stringify(input.index))
  let calls = 0
  const adapter: RankAdapter = (query, items) => {
    calls += 1
    return lexical(query, items)
  }
  const revoked = { ...input.corpus, revision: input.corpus.revision + 1, revoked: [hit] }

  const before = evaluate({ ...input, index: restored })
  const obsolete = evaluate({ ...input, corpus: revoked, index: restored, adapter })
  const rebuilt = buildIndex(input.request, revoked)
  const after = evaluate({ ...input, corpus: revoked, index: rebuilt })

  assert.equal(before.stale, false)
  assert.deepEqual(ids(at(before.results, 0).references), [hit])
  assert.equal(obsolete.stale, true)
  assert.deepEqual(
    obsolete.results.map((result) => result.receipt.reason),
    ['stale-index', 'stale-index'],
  )
  assert.deepEqual(
    obsolete.results.map((result) => result.references),
    [[], []],
  )
  assert.equal(calls, 0)
  assert.notEqual(obsolete.fingerprint, restored.fingerprint)
  assert.deepEqual(
    rebuilt.excluded.filter((entry) => entry.id === hit),
    [{ id: hit, reason: 'revoked' }],
  )
  assert.equal(after.stale, false)
  assert.equal(after.fingerprint, rebuilt.fingerprint)
  assert.equal(at(after.results, 0).receipt.reason, 'low-confidence')
  assert.deepEqual(at(after.results, 0).references, [])
  assert.equal(at(after.results, 0).covered, false)
})

test('a corpus revision change alone obsoletes the index', () => {
  const input = study()

  const report = evaluate({ ...input, corpus: { ...input.corpus, revision: 2 } })

  assert.equal(report.stale, true)
  assert.equal(report.metrics.delivered, 0)
})

test('changing the request version obsoletes the index and leaves nothing eligible', () => {
  const input = study()
  const request = { ...input.request, version: '1.1' }

  const obsolete = evaluate({ ...input, request })
  const rebuilt = buildIndex(request, input.corpus)
  const after = evaluate({ ...input, request, index: rebuilt })

  assert.equal(obsolete.stale, true)
  assert.equal(obsolete.metrics.delivered, 0)
  assert.equal(rebuilt.items.length, 0)
  assert.equal(rebuilt.excluded.length, 5)
  assert.ok(rebuilt.excluded.every((entry) => entry.reason === 'out-of-scope'))
  assert.equal(after.stale, false)
  assert.deepEqual(
    after.results.map((result) => result.receipt.reason),
    ['low-confidence', 'low-confidence'],
  )
  assert.equal(after.metrics.globalPrecision, null)
})

test('swapping the fourth source removes its item and delivers the replacement instead', () => {
  const input = study()
  const hit = studyId(input, 'hit')
  const spare = studyId(input, 'spare')
  const sources = input.request.sources.map((source, slot) => (slot === 3 ? spare : source))
  const request = { ...input.request, sources }

  const obsolete = evaluate({ ...input, request })
  const rebuilt = buildIndex(request, input.corpus)
  const after = evaluate({ ...input, request, index: rebuilt })

  assert.equal(at(input.request.sources, 3), hit)
  assert.equal(obsolete.stale, true)
  assert.equal(obsolete.metrics.delivered, 0)
  assert.deepEqual(
    rebuilt.excluded.filter((entry) => entry.id === hit),
    [{ id: hit, reason: 'unauthorized-source' }],
  )
  assert.ok(ids(rebuilt.items).includes(spare))
  assert.ok(!ids(rebuilt.items).includes(hit))
  assert.equal(after.stale, false)
  assert.deepEqual(ids(at(after.results, 0).references), [spare])
  assert.equal(at(after.results, 0).covered, false)
  assert.deepEqual(after.metrics, {
    cases: 2,
    delivered: 1,
    abstained: 1,
    abstentionRate: 0.5,
    hitAt1: 0,
    hitAt3: 0,
    coverageAt10: 0,
    globalPrecision: 0,
  })
})

test('rejects invalid thresholds and only packs identical text once', () => {
  assert.throws(() => evaluate({ ...study(), minScore: Number.NaN }), /threshold/)
  assert.deepEqual(ids(firstResult(['same', 'same', 'third', 'fourth']).references), [
    itemId(1),
    itemId(3),
    itemId(4),
  ])
})
