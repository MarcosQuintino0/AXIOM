import assert from 'node:assert/strict'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import { ingestKnowledge } from '../../src/context/knowledge/index.js'
import type { Binding, Criterion, Observation } from '../../src/contracts/product-map.js'
import { save } from '../../src/core/persistence/json.js'
import { productMapCommand, resolveProductCatalog } from '../../src/modules/product-map/index.js'
import { queryWork, type ResolveCatalog } from '../../src/modules/product-map/work.js'
import { present } from '../support/fixtures.js'
import { criterionWorkspace } from '../support/product-map-criterion.js'
import {
  contents,
  delivery,
  expectedTotal,
  knowledgeScope,
  temporary,
  totalResult,
} from '../support/product-map-evidence.js'

const request = { schema: 1, blind: false, scopeFile: 'grant.json', delivery, text: 'save' }

function criterion(id: string, change: Partial<Criterion> = {}): Criterion {
  return {
    id,
    revision: 'r1',
    layer: 'backend',
    module: 'Library',
    area: 'Shelf',
    expected: 'Statement kept private',
    source: 'private-source',
    authority: 'approved',
    reviewer: 'private-reviewer',
    mode: 'automated',
    risk: 'low',
    ...change,
  }
}

interface Catalog {
  criteria: Criterion[]
  bindings?: Binding[]
  observations?: Observation[]
  /** Rule and digest cited by each criterion; absent criteria have no reference. */
  rules: Record<string, [item: string, digest: string]>
}

/** Query a synthetic catalog whose authority was already resolved, counting the resolutions. */
function resolvedWorkspace(t: TestContext, catalog: Catalog) {
  const root = temporary(t, 'product-map-work-')
  const { criteria, bindings = [], observations = [], rules } = catalog
  const references = Object.entries(rules).map(([id, [item, digest]]) => ({
    criterion: id,
    item,
    decision: 'review-' + item,
    digest,
  }))
  const map = { schema: 1, delivery, knowledge: { scopeFile: 'grant.json', references } }
  const calls = { total: 0 }
  const resolve: ResolveCatalog = async () => {
    calls.total += 1
    return {
      input: { schema: 1, delivery, criteria, bindings, observations },
      changes: [],
      scope: { partial: 0, unavailable: 0 },
      withheld: 0,
    }
  }
  const query = (change: Record<string, unknown> = {}, mapChange: Record<string, unknown> = {}) => {
    save(join(root, 'map.json'), { ...map, ...mapChange })
    save(join(root, 'request.json'), { ...request, ...change })
    const roots = new Map<string, string>()
    return queryWork({ root, map: 'map.json', request: 'request.json', roots }, resolve)
  }
  return { query, calls }
}

/** Reviewed workspace where a screen and an API criterion cite the same approved rule. */
async function sharedRuleWorkspace(t: TestContext) {
  const workspace = await criterionWorkspace(t)
  const { root, map, criterion: saved, knowledge } = workspace
  const { scope, ref, binding } = await workspace.record(totalResult(18))
  workspace.grant(scope, [ref])
  map.criteria.push(
    { ...saved, id: 'shown-total', layer: 'frontend', area: 'Summary' },
    { ...saved, id: 'unlinked', area: 'Save draft', authority: 'approved', reviewer: 'anita' },
  )
  map.knowledge = {
    scopeFile: 'grant.json',
    references: ['saved-total', 'shown-total'].map((id) => ({
      criterion: id,
      ...knowledge.reference,
    })),
  }
  const query = (change: Record<string, unknown> = {}) => {
    save(join(root, 'map.json'), map)
    save(join(root, 'request.json'), { ...request, ...change })
    return productMapCommand(root, ['work', 'map.json', 'request.json'])
  }
  /** Declare a second session, whose folder does not exist, for the given bindings. */
  const addMissingSession = (bindings: string[]) => {
    const links = bindings.map((id) => ({ ...ref, binding: id }))
    map.sessions.push({ path: 'missing', session: 'other', missionHash: 'other', links })
  }
  return { root, map, binding, query, addMissingSession }
}

test('a session used only by a criterion without a reference is never read', async (t) => {
  const { root, map, binding, query, addMissingSession } = await sharedRuleWorkspace(t)
  map.bindings.push({ ...binding, id: 'unlinked-check', criterion: 'unlinked' })
  const before = await query()
  addMissingSession(['unlinked-check'])

  assert.deepEqual(await query(), before)
  assert.equal(before.omitted.outsideGrant, 1)
  // Map exports keep unreferenced criteria, so they still need every declared session.
  await assert.rejects(resolveProductCatalog(root, map, new Map()), { code: 'ENOENT' })

  addMissingSession(['unregistered'])
  await assert.rejects(query(), /Duplicate session ID/)
  map.sessions.splice(1, 1)
  await assert.rejects(query(), /Expected registered session bindings/)
})

test('an unavailable session of a referenced criterion is reported, even when shared', async (t) => {
  const { map, binding, query, addMissingSession } = await sharedRuleWorkspace(t)
  map.bindings.push({ ...binding, id: 'unlinked-check', criterion: 'unlinked' })
  addMissingSession(['unlinked-check', binding.id])

  await assert.rejects(query(), { code: 'ENOENT' })
})

test('an API match brings the screen criterion of the same rule without lending it coverage', async (t) => {
  const { root, query } = await sharedRuleWorkspace(t)
  const answer = await query()

  assert.equal(answer.status, 'found')
  assert.deepEqual(
    answer.rows.map((row) => [row.id, row.layer, row.match, row.covered, row.execution]),
    [
      ['saved-total', 'backend', 'direct', true, 'passed'],
      ['shown-total', 'frontend', 'associated', false, 'not-run'],
    ],
  )
  const [api, screen] = answer.rows
  assert.deepEqual([api?.coverageFrom, api?.executionFrom], [['session'], ['session']])
  assert.deepEqual([screen?.coverageFrom, screen?.executionFrom], [[], []])
  assert.ok(screen?.match === 'associated' && screen.via === 'saved-total')
  assert.deepEqual(answer.found, { frontend: 1, backend: 1 })
  assert.deepEqual(answer.omitted, { limit: 0, weak: 0, outsideGrant: 1 })

  const text = JSON.stringify(answer)
  const hidden = [expectedTotal, 'helena', 'anita', 'policy', 'receipt', 'unlinked', 'Save cart']
  for (const detail of hidden) assert.ok(!text.includes(detail), 'Answer leaked ' + detail)

  const before = contents(root)
  assert.deepEqual(await query(), answer)
  assert.deepEqual(contents(root), before)
})

test('a revoked source hides its criteria and leaves the topic unknown', async (t) => {
  const { root, query } = await sharedRuleWorkspace(t)
  ingestKnowledge(root, knowledgeScope, { items: [], revoked: ['guide'] })
  const answer = await query()

  assert.equal(answer.status, 'unknown')
  assert.deepEqual(answer.rows, [])
  assert.deepEqual(answer.query, { terms: 1, unknownTerms: 1 })
  assert.equal(answer.omitted.outsideGrant, 3)
})

test('incomplete, blind or differently scoped requests are refused before the catalog is resolved', async (t) => {
  const { query, calls } = resolvedWorkspace(t, { criteria: [], rules: {} })
  const { organization: _organization, ...anonymous } = delivery
  const refused: [Record<string, unknown>, RegExp][] = [
    [{ blind: true }, /Blind or unspecified/],
    [{ blind: undefined }, /Blind or unspecified/],
    [{ schema: 2 }, /request schema/],
    [{ criterion: 'saved-total' }, /Unexpected field/],
    [{ text: undefined }, /bounded nonempty/],
    [{ text: '' }, /bounded nonempty/],
    [{ text: 'de para the' }, /informative term/],
    [{ limit: 0 }, /limit from 1 to 30/],
    [{ limit: 31 }, /limit from 1 to 30/],
    [{ scopeFile: undefined }, /bounded nonempty/],
    [{ scopeFile: 'other.json' }, /scope file mismatch/],
    [{ delivery: anonymous }, /delivery organization/],
    [{ delivery: { ...delivery, organization: 'south' } }, /delivery mismatch/],
    [{ delivery: { ...delivery, components: { api: 'api-40' } } }, /delivery mismatch/],
  ]
  for (const [change, reason] of refused)
    await assert.rejects(query(change), reason, JSON.stringify(change))
  await assert.rejects(query({}, { knowledge: undefined }), /Knowledge configuration/)
  await assert.rejects(
    productMapCommand(temporary(t, 'product-map-work-'), ['work', '../map.json', 'request.json']),
    /declared relative source path/,
  )
  assert.equal(calls.total, 0)
})

test('search ignores case, accents, plurals and joined words, and drops incidental matches', async (t) => {
  const { query, calls } = resolvedWorkspace(t, {
    criteria: [
      criterion('loan', { area: 'Devolução', operation: 'POST /book-loans' }),
      criterion('return', { area: 'Devolução' }),
      criterion('noise', { area: 'Catalog' }),
    ],
    rules: { loan: ['r1', 'd1'], return: ['r2', 'd2'], noise: ['r3', 'd3'] },
  })
  const idsFor = async (text: string) => (await query({ text })).rows.map(({ id }) => id)

  assert.deepEqual(await idsFor('DEVOLUÇÕES'), ['loan', 'return'])
  assert.deepEqual(await idsFor('bookLoan'), ['loan'])
  assert.equal(calls.total, 2)

  const focused = await query({ text: 'library catalog' })
  assert.deepEqual(
    focused.rows.map(({ id }) => id),
    ['noise'],
  )
  assert.equal(focused.omitted.weak, 2)

  const limited = await query({ text: 'devolucao', limit: 1 })
  assert.equal(limited.rows.length, 1)
  assert.equal(limited.omitted.limit, 1)
  assert.equal((await query({ text: 'payroll' })).status, 'unknown')
})

test('unapproved statements are not searched, related by an outdated digest or offered as proof', async (t) => {
  const { reviewer: _reviewer, ...pending } = criterion('pending', {
    area: 'Reservation',
    expected: 'Hidden waitlist statement',
    authority: 'candidate',
  })
  const { reviewer: _other, ...outdated } = criterion('outdated', { authority: 'stale' })
  const { query } = resolvedWorkspace(t, {
    criteria: [pending, outdated],
    rules: { pending: ['rule', 'old'], outdated: ['rule', 'old'] },
  })

  assert.equal((await query({ text: 'waitlist' })).status, 'unknown')
  const { rows } = await query({ text: 'reservation' })
  assert.equal(rows[0]?.knowledge, null)
  const compact = await query({ text: 'reservation', brief: true })
  assert.deepEqual(compact.brief?.rules, [])
  assert.ok(!JSON.stringify(compact).includes('review-rule'))
  assert.deepEqual(
    rows.map((row) => [row.id, row.authority, row.covered, row.next]),
    [['pending', 'candidate', false, 'review-authority']],
  )
})

test('external and historical results keep the exact state and origin given by the map', async (t) => {
  const binding: Binding = {
    id: 'external-check',
    criterion: 'loan',
    revision: 'r1',
    test: 'private test name',
    kind: 'automated',
    status: 'reviewed',
    reviewer: 'private-reviewer',
    assertion: 'private assertion',
    testRevision: 't1',
  }
  const observation: Observation = {
    binding: binding.id,
    run: 'run-1',
    testRevision: 't0',
    delivery,
    checked: true,
    outcome: 'passed',
  }
  const { query } = resolvedWorkspace(t, {
    criteria: [criterion('loan')],
    bindings: [binding],
    observations: [observation],
    rules: { loan: ['r1', 'd1'] },
  })
  const answer = await query({ text: 'shelf' })
  const row = present(answer.rows[0])

  assert.equal(answer.basis, 'product-map')
  assert.deepEqual(
    [row.covered, row.execution, row.coverageFrom, row.executionFrom],
    [true, 'historical', ['external'], ['external']],
  )
  assert.equal(row.next, 'query-criterion')
  assert.ok(!JSON.stringify(answer).includes('private'))
})

/** Give each criterion its own rule, so that none is associated with another. */
function separateRules(criteria: readonly Criterion[]): Catalog['rules'] {
  const rules: Catalog['rules'] = {}
  for (const { id } of criteria) rules[id] = ['rule-' + id, 'digest-' + id]
  return rules
}

/** Reviewed automated binding with one passing external result for the current delivery. */
function passingCheck(target: string, change: Partial<Binding> = {}) {
  const binding: Binding = {
    id: 'check-' + target,
    criterion: target,
    revision: 'r1',
    test: 'private test name',
    kind: 'automated',
    status: 'reviewed',
    reviewer: 'private-reviewer',
    assertion: 'private assertion',
    testRevision: 't1',
    ...change,
  }
  const observation: Observation = {
    binding: binding.id,
    run: 'run-1',
    testRevision: 't1',
    delivery,
    checked: true,
    outcome: 'passed',
  }
  return { binding, observation }
}

test('a manual result does not prove that the reviewed automation ran', async (t) => {
  const criteria = [criterion('item', { operation: 'save' })]
  const automatic = passingCheck('item')
  const manual = passingCheck('item', { id: 'manual', kind: 'manual' })
  const { query } = resolvedWorkspace(t, {
    criteria,
    bindings: [automatic.binding, manual.binding],
    observations: [manual.observation],
    rules: separateRules(criteria),
  })
  const row = present((await query()).rows[0])
  assert.deepEqual(row.coverageFrom, ['external'])
  assert.equal(row.execution, 'passed')
  assert.deepEqual(row.executionFrom, ['manual-external'])
})

test('an associated row never displaces its approved anchor at the limit', async (t) => {
  const criteria = [
    criterion('a', { operation: 'save', authority: 'stale' }),
    criterion('b', { operation: 'save' }),
    criterion('c', { layer: 'frontend' }),
  ]
  const rule: [string, string] = ['rule', 'v1']
  const { query } = resolvedWorkspace(t, { criteria, rules: { a: rule, b: rule, c: rule } })
  for (const limit of [2, 3]) {
    const ids = ['a', 'b', 'c'].slice(0, limit)
    const { rows } = await query({ limit })
    assert.deepEqual(
      rows.map((row) => row.id),
      ids,
    )
    const table = present((await query({ limit, brief: true })).brief)
    assert.deepEqual(
      table.rows.map((row) => row[table.columns.indexOf('id')]),
      ids,
    )
    if (limit === 3) {
      assert.ok(rows[2]?.match === 'associated' && rows[2].via === 'b')
      assert.equal(table.rows[2]?.[table.columns.indexOf('via')], 'b')
    }
  }
})

test('one part of a compound cannot anchor a relation', async (t) => {
  const criteria = [criterion('first', { operation: 'reserve' }), criterion('other')]
  const rules: Catalog['rules'] = { first: ['one', 'v1'], other: ['one', 'v1'] }
  const { query } = resolvedWorkspace(t, { criteria, rules })
  const result = await query({ text: 'reserve_ticket', expand: true })
  assert.equal(result.status, 'unknown')
  assert.deepEqual(result.rows, [])
  assert.equal((await query({ text: 'reserve' })).rows.length, 2)
})

function deskCriteria() {
  const returns = { module: 'Desk', area: 'Returns' }
  return [
    criterion('sibling', returns),
    criterion('joined', { module: 'Billing', area: 'Archive', operation: 'overduebatch' }),
    criterion('elsewhere', { module: 'Billing', area: 'Receipts', operation: 'fine history' }),
    criterion('nearby', { ...returns, operation: 'fine notice' }),
    criterion('anchor', { ...returns, operation: 'overdue fine' }),
    criterion('unrelated', { module: 'Staff', area: 'Roster' }),
  ]
}

test('expansion appends connected weak matches in review order and leaves relevant rows intact', async (t) => {
  const criteria = deskCriteria()
  const { query } = resolvedWorkspace(t, { criteria, rules: separateRules(criteria) })
  const text = 'overdue fine'
  const plain = await query({ text })
  const expanded = await query({ text, expand: true })

  assert.deepEqual(
    plain.rows.map(({ id }) => id),
    ['anchor'],
  )
  assert.equal(plain.omitted.weak, 2)
  assert.equal(plain.expansion, undefined)
  assert.deepEqual(expanded.rows.slice(0, plain.rows.length), plain.rows)
  assert.deepEqual(expanded.found, plain.found)
  assert.deepEqual(
    expanded.rows.slice(1).map((row) => {
      assert.ok(row.match === 'weak')
      return [row.id, row.matchedTerms, row.via, row.authority, row.next]
    }),
    [
      ['nearby', 1, 'anchor', 'approved', 'review-match'],
      ['elsewhere', 1, undefined, 'approved', 'review-match'],
      ['joined', 1, undefined, 'approved', 'review-match'],
      ['sibling', 0, 'anchor', 'approved', 'review-match'],
    ],
  )
  assert.deepEqual(expanded.expansion, { terms: 3, feature: 1, shown: 4 })
  assert.equal(expanded.omitted.weak, 0)

  const limited = await query({ text, expand: true, limit: 3 })
  assert.deepEqual(limited.rows, expanded.rows.slice(0, 3))
  assert.deepEqual(limited.expansion, { terms: 3, feature: 1, shown: 2 })
  assert.deepEqual(limited.omitted, { limit: 0, weak: 2, outsideGrant: 0 })

  const full = await query({ text, expand: true, limit: 1 })
  assert.deepEqual(full.rows, plain.rows)
  assert.equal(full.omitted.weak, 4)
})

test('expansion needs a direct match and never searches unapproved or unlinked criteria', async (t) => {
  const { reviewer: _reviewer, ...pending } = criterion('pending', {
    module: 'Staff',
    area: 'Roster',
    expected: 'Hidden overdue statement',
    authority: 'candidate',
  })
  const criteria = [...deskCriteria(), pending]
  const rules = separateRules(criteria)
  const unlinked = criterion('unlinked', { module: 'Desk', area: 'Returns' })
  const { query } = resolvedWorkspace(t, { criteria: [...criteria, unlinked], rules })

  const answer = await query({ text: 'overdue fine', expand: true, limit: 30 })
  const ids = answer.rows.map(({ id }) => id)
  for (const id of ['pending', 'unlinked', 'unrelated']) assert.ok(!ids.includes(id), id)
  assert.equal(answer.omitted.outsideGrant, 1)

  // The joined operation contains this term, but no direct match can anchor the clue.
  const unanchored = await query({ text: 'batch', expand: true })
  assert.equal(unanchored.status, 'unknown')
  assert.deepEqual(unanchored.rows, [])
  assert.deepEqual(unanchored.expansion, { terms: 0, feature: 0, shown: 0 })
})

test('weak matches keep their own evidence when a link or an authority was revoked', async (t) => {
  const criteria = [
    criterion('checked', { operation: 'returns' }),
    criterion('old-link'),
    criterion('revoked-link'),
    criterion('stale-rule', { authority: 'stale' }),
  ]
  const checks = [
    passingCheck('checked'),
    passingCheck('old-link', { revision: 'r0' }),
    passingCheck('revoked-link', { status: 'rejected' }),
    passingCheck('stale-rule'),
  ]
  const { query } = resolvedWorkspace(t, {
    criteria,
    bindings: checks.map(({ binding }) => binding),
    observations: checks.map(({ observation }) => observation),
    rules: separateRules(criteria),
  })
  const { rows } = await query({ text: 'returns', expand: true })

  assert.deepEqual(
    rows.map((row) => [row.id, row.authority, row.covered, row.coverageFrom, row.execution]),
    [
      ['checked', 'approved', true, ['external'], 'passed'],
      ['old-link', 'approved', false, [], 'historical'],
      ['revoked-link', 'approved', false, [], 'inconclusive'],
      ['stale-rule', 'stale', false, [], 'inconclusive'],
    ],
  )
  assert.deepEqual(
    rows.map(({ next }) => next),
    ['query-criterion', 'review-match', 'review-match', 'review-match'],
  )
})

test('a brief answer states the same facts as the detailed one in less space', async (t) => {
  const criteria = [
    ...deskCriteria(),
    criterion('screen', { layer: 'frontend', module: 'Portal', area: 'Account' }),
  ]
  const digest = 'd'.repeat(64)
  const rules = separateRules(criteria)
  for (const id of ['anchor', 'screen', 'nearby']) rules[id] = ['shared', digest]
  const { binding, observation } = passingCheck('anchor')
  const { query } = resolvedWorkspace(t, {
    criteria,
    bindings: [binding],
    observations: [observation],
    rules,
  })
  const change = { text: 'overdue fine', expand: true }
  const { rows, ...summary } = await query(change)
  const { rows: noRows, brief, ...briefSummary } = await query({ ...change, brief: true })
  const table = present(brief)

  assert.deepEqual(briefSummary, summary)
  assert.deepEqual(noRows, [])
  const kinds = new Set(rows.map(({ match }) => match))
  assert.deepEqual(kinds, new Set(['direct', 'associated', 'weak']))
  const decoded = table.rows.map((cells) => {
    assert.equal(cells.length, table.columns.length)
    const row = Object.fromEntries(table.columns.map((column, index) => [column, cells[index]]))
    return { ...row, rule: row.rule === null ? null : table.rules[Number(row.rule)] }
  })
  assert.deepEqual(
    decoded,
    rows.map((row) => ({
      id: row.id,
      revision: row.revision,
      layer: row.layer,
      module: row.module,
      area: row.area,
      operation: row.operation ?? null,
      match: row.match,
      terms: row.match === 'associated' ? null : row.matchedTerms,
      via: row.match === 'direct' ? null : (row.via ?? null),
      mode: row.mode,
      authority: row.authority,
      coverage: row.covered ? row.coverageFrom.join('+') : 'none',
      execution: row.execution,
      executionFrom: row.executionFrom.join('+') || 'none',
      rule: row.knowledge ? [row.knowledge.item, row.knowledge.decision] : null,
      next: row.next,
    })),
  )
  assert.equal(table.rules.filter(([item]) => item === 'shared').length, 1)

  const compactText = JSON.stringify(table)
  assert.ok(compactText.length < JSON.stringify(rows).length)
  for (const detail of ['private', digest, 'grant.json'])
    assert.ok(!compactText.includes(detail), 'Brief answer leaked ' + detail)
})

test('answer options are strict, off by default and never relax the request rules', async (t) => {
  const criteria = deskCriteria()
  const { query, calls } = resolvedWorkspace(t, { criteria, rules: separateRules(criteria) })
  const { organization: _organization, ...anonymous } = delivery
  const options = { brief: true, expand: true }
  const refused: [Record<string, unknown>, RegExp][] = [
    [{ brief: 'true' }, /boolean work option/],
    [{ expand: 1 }, /boolean work option/],
    [{ ...options, blind: true }, /Blind or unspecified/],
    [{ ...options, blind: undefined }, /Blind or unspecified/],
    [{ ...options, delivery: anonymous }, /delivery organization/],
  ]
  for (const [change, reason] of refused)
    await assert.rejects(query(change), reason, JSON.stringify(change))
  await assert.rejects(query(options, { knowledge: undefined }), /Knowledge configuration/)
  assert.equal(calls.total, 0)

  const text = 'overdue fine'
  assert.deepEqual(await query({ text, brief: false, expand: false }), await query({ text }))
})

test('a revoked source leaves no weak matches, in either answer form', async (t) => {
  const { root, query } = await sharedRuleWorkspace(t)
  ingestKnowledge(root, knowledgeScope, { items: [], revoked: ['guide'] })
  const detailed = await query({ expand: true })
  const brief = await query({ expand: true, brief: true })

  assert.deepEqual([detailed.status, detailed.rows], ['unknown', []])
  assert.deepEqual([brief.status, brief.brief?.rows, brief.brief?.rules], ['unknown', [], []])
  assert.equal(brief.omitted.outsideGrant, 3)
})
