import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  createLedger,
  type MemoryFact,
  type MemoryLedger,
  parseLedger,
  recordFact,
  renameFact,
  retireFact,
  setComponent,
} from '../../src/context/knowledge/memory.js'
import { continuity, continuityNotice } from '../../src/context/knowledge/memory-continuity.js'
import { digest } from '../../src/core/shared/hash.js'

const product = { organization: 'org-a', scope: 'billing', product: 'orders' }
const ui = { id: 'ui', version: '1.0' }
const api = { id: 'api', version: '2.0' }
const value = 'sentinel-value'
const otherValue = 'sentinel-other'
const source = { id: 'sentinel-source', kind: 'ticket', revision: 'sentinel-rev' } as const
const checkoutFee = { id: 'checkout', component: 'ui', keys: ['fee'] }

function fact(overrides: Partial<MemoryFact> = {}): MemoryFact {
  return {
    id: 'sentinel-fee',
    class: 'observation',
    product,
    component: ui,
    delivery: 'd-08',
    source,
    revision: 1,
    statement: 'sentinel statement',
    claim: { key: 'fee', value },
    recordedOn: '2026-12-01',
    validFrom: '2026-01-01',
    validTo: '2027-06-01',
    evidence: [digest('sentinel evidence')],
    ...overrides,
  }
}

/** A fact whose independent check verified exactly its own delivery, pins and claim. */
function rule(overrides: Partial<MemoryFact> = {}, checkedOn = '2026-12-10'): MemoryFact {
  const stated = fact({ class: 'rule', ...overrides })
  const { claim, component, dependsOn = [], delivery } = stated
  assert.ok(claim)
  const confirmation = {
    source: { id: 'sentinel-checker', kind: 'test', revision: 'sentinel-check-rev' } as const,
    checkedOn,
    evidence: digest('sentinel check'),
    subject: { product, delivery, components: [component, ...dependsOn], claim },
  }
  return { ...stated, confirmation }
}

function ledgerOf(...facts: MemoryFact[]): MemoryLedger {
  const pinned = setComponent(setComponent(createLedger(product), ui), api)
  return facts.reduce((ledger, next) => recordFact(ledger, next), pinned)
}

function request(paths: unknown = [checkoutFee], overrides: object = {}) {
  return { product, delivery: 'd-08', asOf: '2026-12-15', paths, ...overrides }
}

function reference(id: string, key = 'fee', expected = value) {
  const cited = { ...source }
  return { id, component: 'ui', key, expected, source: cited }
}

function outcome(ledger: MemoryLedger, input: unknown = request()) {
  const { references, paths } = continuity(ledger, input)
  return { references, paths }
}

const nothing = { references: [], paths: [] }

test('a live conflict without a claim cannot be scoped to a key and blocks projection', () => {
  const conflict = fact({ id: 'unscoped', class: 'conflict' })
  delete conflict.claim
  assert.throws(() => outcome(ledgerOf(rule(), conflict)), /Unscoped memory conflict/)
})

function recheckOnly(id: string, expected = value) {
  return {
    references: [reference(id, 'fee', expected)],
    paths: [{ id: 'checkout', recheck: [id], revalidate: [] }],
  }
}

/** Every private string carries "sentinel", so a leak into the projection is detectable. */
function assertRevalidateOnly(ledger: MemoryLedger, paths = [checkoutFee]) {
  const result = continuity(ledger, request(paths))
  assert.deepEqual(result.references, [])
  assert.deepEqual(
    result.paths,
    paths.map(({ id, keys }) => ({ id, recheck: [], revalidate: keys })),
  )
  assert.doesNotMatch(JSON.stringify(result), /sentinel|[a-f0-9]{64}/)
}

test('a current trusted rule is projected with its expected value and fact source', () => {
  assert.ok(continuityNotice.length > 0)
  assert.deepEqual(continuity(ledgerOf(rule({ dependsOn: [api] })), request()), {
    product,
    delivery: 'd-08',
    asOf: '2026-12-15',
    notice: continuityNotice,
    ...recheckOnly('sentinel-fee'),
  })
})

test('a confirmation exactly 180 days old is still referenced', () => {
  assert.deepEqual(outcome(ledgerOf(rule({}, '2026-06-18'))), recheckOnly('sentinel-fee'))
})

const stale: [string, () => MemoryLedger][] = [
  ['expired validity', () => ledgerOf(rule({ validTo: '2026-12-14' }))],
  ['future validity', () => ledgerOf(rule({ validFrom: '2026-12-16' }, '2026-12-16'))],
  ['a confirmation 181 days old', () => ledgerOf(rule({}, '2026-06-17'))],
  ['an earlier delivery', () => ledgerOf(rule({ delivery: 'd-07' }))],
  ['a changed component', () => setComponent(ledgerOf(rule()), { ...ui, version: '1.1' })],
  [
    'a changed dependency',
    () => setComponent(ledgerOf(rule({ dependsOn: [api] })), { ...api, version: '2.1' }),
  ],
  ['an unregistered component', () => recordFact(createLedger(product), rule())],
  [
    'an unregistered dependency',
    () => recordFact(setComponent(createLedger(product), ui), rule({ dependsOn: [api] })),
  ],
  [
    'a component registered twice',
    () => parseLedger({ ...ledgerOf(rule()), components: [ui, { ...ui, version: '9.9' }] }),
  ],
  [
    'a dependency registered twice',
    () => parseLedger({ ...ledgerOf(rule({ dependsOn: [api] })), components: [ui, api, api] }),
  ],
  ['an observation', () => ledgerOf(rule({ class: 'observation' }))],
  ['a hypothesis', () => ledgerOf(rule({ class: 'hypothesis' }))],
  ['a proposal', () => ledgerOf(rule({ class: 'proposal' }))],
  [
    'a quarantined rule',
    () => {
      const held = [{ id: 'sentinel-fee', takenOn: '2026-12-12' }]
      return parseLedger({ ...ledgerOf(rule()), quarantine: held })
    },
  ],
]

for (const [name, build] of stale) {
  test(`${name} only asks to revalidate the key without disclosing memory`, () => {
    assertRevalidateOnly(build())
  })
}

const differing = { claim: { key: 'fee', value: otherValue } }
const disputes: [string, MemoryFact[]][] = [
  ['divergent rules on one component', [rule(), rule({ id: 'sentinel-b', ...differing })]],
  [
    'a divergent rule on another component',
    [rule(), rule({ id: 'sentinel-b', component: api, ...differing })],
  ],
  ['a divergent observation', [rule(), fact({ id: 'sentinel-b', ...differing })]],
  [
    'a conflict entry repeating the same value',
    [rule(), fact({ id: 'sentinel-b', class: 'conflict', component: api })],
  ],
  ['a tied revision with two values', [rule(), rule(differing)]],
]

for (const [name, facts] of disputes) {
  test(`${name} disputes the key, so no value is referenced`, () => {
    assertRevalidateOnly(ledgerOf(...facts))
  })
}

test('a claim hidden by a tied revision is disputed in either arrival order', () => {
  // The view keeps the "discount" body, which sorts first, and hides the "fee" one.
  const tie = [rule({ claim: { key: 'discount', value } }), rule()]
  const sibling = rule({ id: 'sentinel-sibling' })
  const paths = [{ ...checkoutFee, keys: ['fee', 'discount'] }]
  for (const bodies of [tie, [...tie].reverse()]) {
    assertRevalidateOnly(ledgerOf(...bodies, sibling), paths)
  }
})

test('a component hidden by a tied revision is disputed in either arrival order', () => {
  // The view keeps the "api" body, which sorts first, and hides the "ui" one.
  const tie = [rule({ component: api }), rule()]
  const sibling = rule({ id: 'sentinel-sibling' })
  const paths = [checkoutFee, { id: 'service', component: 'api', keys: ['fee'] }]
  for (const bodies of [tie, [...tie].reverse()]) {
    assertRevalidateOnly(ledgerOf(...bodies, sibling), paths)
    assertRevalidateOnly(ledgerOf(...bodies))
  }
})

test('a hypothesis with another value does not unseat a trusted rule', () => {
  const guess = fact({ id: 'sentinel-guess', class: 'hypothesis', ...differing })
  assert.deepEqual(outcome(ledgerOf(rule(), guess)), recheckOnly('sentinel-fee'))
})

test('agreeing trusted rules yield a single reference with the smallest id', () => {
  const facts = [rule({ id: 'sentinel-b' }), rule({ id: 'sentinel-a' })]
  assert.deepEqual(outcome(ledgerOf(...facts)), recheckOnly('sentinel-a'))
})

test('an ineligible smaller id does not hide an eligible rule', () => {
  const facts = [rule({ id: 'sentinel-a', delivery: 'd-07' }), rule({ id: 'sentinel-b' })]
  assert.deepEqual(outcome(ledgerOf(...facts)), recheckOnly('sentinel-b'))
})

const retirement = fact({ class: 'retired', revision: 3 })
const gone: [string, () => MemoryLedger][] = [
  ['a tombstoned fact', () => retireFact(ledgerOf(rule()), 'sentinel-fee', '2026-12-10', 'gone')],
  ['a retired revision', () => ledgerOf(rule(), retirement)],
  [
    'a fact retired through its old id',
    () => {
      const renamed = renameFact(ledgerOf(rule()), 'sentinel-fee', 'sentinel-new')
      return retireFact(renamed, 'sentinel-fee', '2026-12-10', 'gone')
    },
  ],
  [
    'a renamed fact with a retired revision',
    () => {
      const renamed = renameFact(ledgerOf(rule()), 'sentinel-fee', 'sentinel-new')
      return recordFact(renamed, { ...retirement, id: 'sentinel-new' })
    },
  ],
  ['a fact about another key', () => ledgerOf(rule({ claim: { key: 'tax', value } }))],
  ['a fact recorded after the requested day', () => ledgerOf(rule({ recordedOn: '2026-12-16' }))],
]

for (const [name, build] of gone) {
  test(`${name} is not memory of the path, which is omitted`, () => {
    assert.deepEqual(outcome(build()), nothing)
  })
}

test('a retired divergent rule no longer disputes the current one', () => {
  const both = ledgerOf(rule(), rule({ id: 'sentinel-old', ...differing }))
  const ledger = retireFact(both, 'sentinel-old', '2026-12-10', 'superseded')
  assert.deepEqual(outcome(ledger), recheckOnly('sentinel-fee'))
})

test('a renamed rule is referenced by its canonical id', () => {
  const ledger = renameFact(ledgerOf(rule()), 'sentinel-fee', 'sentinel-new')
  assert.deepEqual(outcome(ledger), recheckOnly('sentinel-new'))
})

test('a later revision does not hide the one current on the requested day', () => {
  const ledger = ledgerOf(rule(), rule({ revision: 2, recordedOn: '2026-12-16', ...differing }))
  assert.deepEqual(outcome(ledger), recheckOnly('sentinel-fee'))
  const after = request([checkoutFee], { asOf: '2026-12-16' })
  assert.deepEqual(outcome(ledger, after), recheckOnly('sentinel-fee', otherValue))
})

test('another organization, scope or product cannot read the ledger', () => {
  const ledger = ledgerOf(rule())
  for (const change of [{ organization: 'org-b' }, { scope: 'sales' }, { product: 'carts' }]) {
    const twin = request([checkoutFee], { product: { ...product, ...change } })
    assert.throws(() => continuity(ledger, twin), /another product/)
  }
})

test('a foreign fact inside a hand-built ledger is refused', () => {
  const foreign = rule({ id: 'sentinel-b', product: { ...product, scope: 'sales' } })
  const ledger = ledgerOf(rule())
  const tampered = { ...ledger, facts: [...ledger.facts, foreign] }
  assert.throws(() => continuity(tampered, request()), /another product/)
})

const unbound: [string, string, string][] = [
  ['the same key on another component', 'other', 'fee'],
  ['a component that is only a dependency', 'api', 'fee'],
  ['a component differing in case', 'UI', 'fee'],
  ['a key differing in case', 'ui', 'Fee'],
  ['an object member used as key', 'ui', 'constructor'],
  ['another object member used as key', 'ui', 'toString'],
  ['an object member used as component', 'constructor', 'fee'],
]

for (const [name, component, key] of unbound) {
  test(`binding is exact, so ${name} finds nothing`, () => {
    const paths = [{ id: 'checkout', component, keys: [key] }]
    assert.deepEqual(outcome(ledgerOf(rule({ dependsOn: [api] })), request(paths)), nothing)
  })
}

test('references are shared across paths and everything follows the request order', () => {
  const ledger = ledgerOf(
    rule({ id: 'sentinel-a', claim: { key: 'fee', value } }),
    rule({ id: 'sentinel-z', claim: { key: 'tax', value } }),
    fact({ id: 'sentinel-m', claim: { key: 'zeta', value } }),
    fact({ id: 'sentinel-n', claim: { key: 'alpha', value } }),
  )
  const input = request([
    { id: 'z-path', component: 'ui', keys: ['zeta', 'tax', 'unknown', 'alpha', 'fee'] },
    { id: 'a-path', component: 'ui', keys: ['fee', 'tax'] },
  ])
  const expected = {
    references: [reference('sentinel-z', 'tax'), reference('sentinel-a', 'fee')],
    paths: [
      { id: 'z-path', recheck: ['sentinel-z', 'sentinel-a'], revalidate: ['zeta', 'alpha'] },
      { id: 'a-path', recheck: ['sentinel-a', 'sentinel-z'], revalidate: [] },
    ],
  }
  assert.deepEqual(outcome(ledger, input), expected)
  assert.deepEqual(outcome({ ...ledger, facts: [...ledger.facts].reverse() }, input), expected)
  assert.deepEqual(outcome(ledger, input), expected)
})

function numbered(length: number) {
  return Array.from({ length }, (_, index) => `n${index}`)
}

function pathsOf(length: number) {
  return numbered(length).map((id) => ({ ...checkoutFee, id }))
}

test('twelve paths and six keys are accepted', () => {
  const ledger = ledgerOf(rule())
  assert.equal(continuity(ledger, request(pathsOf(12))).paths.length, 12)
  const keys = ['fee', ...numbered(5)]
  const full = request([{ ...checkoutFee, keys }])
  assert.deepEqual(outcome(ledger, full), recheckOnly('sentinel-fee'))
})

test('the keys of a path are read only once', () => {
  let reads = 0
  const path = {
    id: 'checkout',
    component: 'ui',
    get keys() {
      reads += 1
      return reads === 1 ? ['fee'] : numbered(7)
    },
  }
  const result = outcome(ledgerOf(rule()), request([path]))
  assert.equal(reads, 1)
  assert.deepEqual(result, recheckOnly('sentinel-fee'))
})

function withPath(overrides: object) {
  return request([{ ...checkoutFee, ...overrides }])
}

function sparse(entry: unknown) {
  const list = [entry]
  list.length = 2
  return list
}

const inherited: unknown = Object.setPrototypeOf(request(), { inherited: true })
const refused: [string, unknown, RegExp?][] = [
  ['no paths', request([]), /1 to 12 paths/],
  ['thirteen paths', request(pathsOf(13)), /1 to 12 paths/],
  ['paths that are not a list', request('checkout'), /1 to 12 paths/],
  ['a repeated path id', request([checkoutFee, checkoutFee]), /Duplicate continuity path/],
  ['no keys', withPath({ keys: [] }), /1 to 6 keys/],
  ['seven keys', withPath({ keys: numbered(7) }), /1 to 6 keys/],
  ['keys that are not a list', withPath({ keys: 'fee' }), /1 to 6 keys/],
  ['a repeated key', withPath({ keys: ['fee', 'fee'] }), /Duplicate continuity key/],
  ['an invalid path id', withPath({ id: 'bad id' }), /Invalid continuity/],
  ['an invalid component', withPath({ component: '' }), /Invalid continuity/],
  ['an invalid key', withPath({ keys: ['bad key'] }), /Invalid continuity/],
  ['a null request', null],
  ['a list as request', [request()]],
  ['a text request', 'checkout'],
  ['an extra request field', request([checkoutFee], { extra: true })],
  ['an extra product field', request([checkoutFee], { product: { ...product, extra: 'x' } })],
  ['an extra path field', withPath({ extra: true })],
  ['a missing delivery', request([checkoutFee], { delivery: undefined })],
  ['a missing day', request([checkoutFee], { asOf: undefined })],
  ['a missing component', withPath({ component: undefined })],
  ['an impossible day', request([checkoutFee], { asOf: '2026-02-30' })],
  ['a sparse path list', request(sparse(checkoutFee))],
  ['a sparse key list', withPath({ keys: sparse('fee') })],
  ['a request with another prototype', inherited],
]

for (const [name, input, message] of refused) {
  test(`the closed request contract refuses ${name}`, () => {
    const run = () => continuity(ledgerOf(rule()), input)
    if (message) assert.throws(run, message)
    else assert.throws(run)
  })
}

function deepFreeze<T>(target: T): T {
  if (typeof target !== 'object' || target === null) return target
  const children: unknown[] = Object.values(target)
  children.forEach(deepFreeze)
  return Object.freeze(target)
}

test('projecting works on frozen input and leaves it unchanged', () => {
  const ledger = ledgerOf(rule({ dependsOn: [api] }))
  const input = request()
  const before = structuredClone({ ledger, input })
  continuity(deepFreeze(ledger), deepFreeze(input))
  assert.deepEqual({ ledger, input }, before)
})

test('changing a projection never reaches the ledger or the request', () => {
  const ledger = ledgerOf(rule())
  const input = structuredClone(request())
  const before = structuredClone({ ledger, input })
  const result = continuity(ledger, input)
  const [first, path] = [result.references[0], result.paths[0]]
  assert.ok(first && path)
  Reflect.set(result.product, 'organization', 'changed')
  Reflect.set(first.source, 'revision', 'changed')
  Reflect.set(first, 'expected', 'changed')
  Reflect.set(path.recheck, '0', 'changed')
  assert.deepEqual({ ledger, input }, before)
})
