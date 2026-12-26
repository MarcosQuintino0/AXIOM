import assert from 'node:assert/strict'
import test from 'node:test'

import { trails } from '../../scripts/acervo/trails.js'
import type { KnowledgeItem, KnowledgeScope } from '../../src/context/knowledge/index.js'
import { fingerprint, lineId } from '../../src/context/knowledge/merge.js'
import { authorizedView } from '../../src/context/knowledge/view.js'
import { taskContext } from '../../src/modules/knowledge/task.js'

const pilots = { continuation: true, definitions: true, reviews: true, terminology: true }
const start = 'Checkout closes through the settlement ledger'
const second = 'Settlement ledger rejects duplicated entries'

function line(source: string, text: string, number = 1): KnowledgeItem {
  const origin = `inputs/${source}.md · ${source}@r1`
  return {
    id: lineId(source, number),
    source,
    kind: 'document',
    origin,
    line: number,
    version: '1',
    text,
  }
}

/** Use the real grant, so gaps, conflicts and stale records are computed as in production. */
function collection(items: KnowledgeItem[], unavailable: string[] = []) {
  const sources = [...new Set(items.map(({ source }) => source))]
  const scope: KnowledgeScope = {
    organization: 'north',
    product: 'store',
    version: '1',
    asOf: '2026-12-26',
    sources,
    blind: false,
  }
  const { asOf, version } = scope
  const snapshot = { asOf, version, revision: 3, items, removed: [], unavailable }
  return authorizedView(scope, snapshot, new Set())
}

const fillers = Array.from({ length: 24 }, (_, index) =>
  line('notices', `Garden notice ${index}`, index + 1),
)

test('a shared phrase or identifier leads to a second source labeled as a clue', () => {
  const items = [
    line('manual', start),
    line('api', second),
    line('office', 'Plants need watering on Monday'),
  ]
  const [extra, ...others] = trails(collection(items), 'checkout closes').extras
  assert.ok(extra)
  assert.deepEqual(others, [])
  assert.deepEqual([extra.source, extra.line, extra.text], ['api', 1, second])
  assert.deepEqual([extra.role, extra.anchor], ['clue', lineId('manual', 1)])
  assert.deepEqual(extra.shared, ['settlement ledger'])

  const coded = [line('manual', 'Checkout sets orderStatus'), line('api', 'Reads order_status')]
  const [identified] = trails(collection(coded), 'checkout').extras
  assert.equal(identified?.source, 'api')
  assert.deepEqual(
    trails(collection(coded), 'checkout order status', { primaryLimit: 1 }).extras,
    [],
  )
})

test('question terms, dates and a single rare word do not open a trail', () => {
  const repeated = [
    line('manual', 'Refund window opens 2026-12-25'),
    line('api', 'Refund window ends 2026-12-25'),
  ]
  assert.deepEqual(trails(collection(repeated), 'refund window', { primaryLimit: 1 }).extras, [])

  const words = [
    line('manual', 'Checkout needs zebrawood, cabinets, lacquer'),
    line('api', 'Lacquer supplier ships zebrawood'),
    line('office', 'Cabinets arrive later'),
  ]
  const found = trails(collection([...words, ...fillers]), 'checkout').extras
  assert.deepEqual(
    found.map(({ source }) => source),
    ['api'],
  )
  assert.deepEqual(trails(collection(words), 'checkout').extras, [])
})

test('contested, reviewed, unavailable and out-of-date records neither appear nor count', () => {
  const clean = [line('manual', start), line('api', second)]
  const refuted = line('refuted', 'Settlement ledger accepts everything')
  const references = [{ id: refuted.id, digest: fingerprint(refuted) }]
  const decision: KnowledgeItem = {
    ...line('review', 'Settlement ledger statement rejected'),
    kind: 'decision',
    derivedFrom: [refuted.id],
    review: {
      organization: 'north',
      product: 'store',
      revision: 2,
      reviewedOn: '2026-12-20',
      author: 'first',
      reviewer: 'second',
      verdict: 'refuted',
      reason: 'Observed otherwise',
      references,
    },
  }
  const claims = ['1', '2'].map((value) => ({
    ...line(`claim${value}`, `Settlement ledger retries ${value}`),
    claim: { key: 'ledger.retries', value },
  }))
  const offline = line('offline', 'Settlement ledger offline copy')
  const view = collection([...clean, refuted, decision, ...claims, offline], ['offline'])
  assert.equal(view.conflicts.length, 1)
  const [sample] = view.items
  assert.ok(sample)
  const outsideValidity: Partial<KnowledgeItem>[] = [
    { validTo: '2026-12-25' },
    { validFrom: '2026-12-27' },
  ]
  const dated = outsideValidity.map((dates, index) => ({
    ...sample,
    ...line(`dated${index}`, `Settlement ledger period ${index}`),
    ...dates,
  }))
  const result = trails({ ...view, items: [...view.items, ...dated] }, 'checkout closes')
  const expected = trails(collection(clean), 'checkout closes')
  assert.equal(expected.extras.length, 1)
  assert.deepEqual(result.extras, expected.extras)
  assert.deepEqual(trails({ ...view, excluded: ['api'] }, 'checkout closes').extras, [])
})

test('the primary package stays intact and its records are never repeated', () => {
  const items = [
    line('manual', start),
    line('manual', 'Exceto pedidos cancelados', 2),
    line('ledger', 'Checkout closes after the settlement ledger answers'),
    line('api', second),
    ...fillers,
  ]
  const view = collection(items)
  const text = 'checkout closes'
  const ordinary = taskContext(view, 'investigate', { text, limit: 5, maxChars: 6000, ...pilots })
  const { primary, extras } = trails(view, text)
  assert.deepEqual(primary, ordinary)
  assert.ok(primary.hits.some((hit) => hit.continuation))
  assert.deepEqual(
    extras.map(({ source }) => source),
    ['api'],
  )
  const none = trails(view, 'warranty')
  assert.deepEqual([none.primary.nextAction, none.extras, none.usedChars], ['no-context', [], 0])
})

test('clues alternate sources and respect the shared budget and the total limit', () => {
  const items = [
    line('manual', start),
    ...['alpha', 'beta', 'gamma'].map((name, index) =>
      line('api', `Settlement ledger ${name}`, index + 1),
    ),
    line('operations', 'Settlement ledger delta'),
    ...fillers,
  ]
  const view = collection(items)
  const text = 'checkout closes'
  const full = trails(view, text)
  const sources = full.extras.map(({ source }) => source)
  assert.deepEqual(sources.slice(0, 2).sort(), ['api', 'operations'])
  assert.deepEqual(sources.slice(2), ['api'])
  assert.equal(full.usedChars, full.primary.usedChars + JSON.stringify(full.extras).length)

  assert.deepEqual(trails(view, text, { maxChars: full.usedChars }).extras, full.extras)
  const tight = trails(view, text, { maxChars: full.usedChars - 1 })
  assert.ok(tight.extras.length < full.extras.length && tight.usedChars < full.usedChars)
  const bare = trails(view, text, { maxChars: full.primary.usedChars })
  assert.deepEqual([bare.extras, bare.usedChars], [[], full.primary.usedChars])

  assert.equal(trails(view, text, { primaryLimit: 1, totalLimit: 2 }).extras.length, 1)
  assert.deepEqual(trails(view, text, { primaryLimit: 1, totalLimit: 1 }).extras, [])
})

test('invalid text and limits are rejected', () => {
  const view = collection([line('manual', start)])
  assert.throws(() => trails(view, ' '), /1 to 2000 characters/)
  for (const primaryLimit of [0, 1.5, 101])
    assert.throws(() => trails(view, 'checkout', { primaryLimit }), /limit/)
  for (const chars of [0, 1.5, 100001])
    assert.throws(() => trails(view, 'checkout', { maxChars: chars }), /character budget/)
  for (const total of [4, 5.5, 101, Number.NaN])
    assert.throws(() => trails(view, 'checkout', { totalLimit: total }), /total limit/)
})
