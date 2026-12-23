import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'

import type {
  CriterionState,
  ExchangeContext,
  PreviousRecord,
  Proposal,
  Tag,
} from '../../src/modules/automation/maintenance/exchange/model.js'
import { outdatedRecords } from '../../src/modules/automation/maintenance/exchange/outdated.js'
import {
  parseTag,
  proposalId,
  tagOf,
  tagText,
} from '../../src/modules/automation/maintenance/exchange/tag.js'
import { loadMaintenance } from '../../src/modules/automation/maintenance/request.js'
import { workspace } from '../support/maintenance-fixtures.js'

const identity = { organization: 'lab', product: 'reservas', version: '2.0' }

async function setup(t: TestContext, state: CriterionState = 'linked') {
  const { root, request } = workspace(t)
  const maintenance = await loadMaintenance(root, request())
  const { current: run } = maintenance
  const [requirement] = maintenance.requirements.requirements
  assert.ok(run && requirement)
  const context: ExchangeContext = {
    request: {
      maintenance: 'qa/manutencao.json',
      scope: 'scope.json',
      catalog: 'catalog.json',
      delivery: 'v1',
      source: 'automacao',
      responsible: 'qa-reservas',
      reviewer: 'revisor',
      links: [],
    },
    maintenance,
    run,
    view: {
      ...identity,
      asOf: '2026-12-23',
      revision: 1,
      items: [],
      conflicts: [],
      gaps: [],
      excluded: [],
    },
    revoked: [],
    criteria: new Map([['RES-01', { rule: 'RES-01', revision: '3', state, record: null }]]),
  }
  return {
    context,
    control: tagOf(identity, requirement, 'test', 'control'),
    divergence: tagOf(identity, requirement, 'evidence', 'divergence'),
    detection: tagOf(identity, requirement, 'evidence', 'control'),
  }
}

function record(id: string, tag: Tag, stale = false): PreviousRecord {
  return { tag, record: id, digest: 'a'.repeat(64), source: 'automacao.' + tag.kind, stale }
}

function proposal(tag: Tag): Proposal {
  return {
    id: proposalId(tag),
    tag,
    state: 'new',
    rule: 'RES-01',
    revision: '3',
    criterion: 'linked',
    requirements: ['RES-01-A'],
    references: [],
    text: tagText(tag),
    responsible: 'qa-reservas',
    nextStep: 'Revisar',
  }
}

function reasons(context: ExchangeContext, previous: PreviousRecord[], tags: Tag[]) {
  return outdatedRecords(context, previous, tags.map(proposal)).map((item) => [
    item.record,
    item.reason,
  ])
}

test('a record is outdated by the first reason that applies', async (t) => {
  const { context, control, divergence, detection } = await setup(t)
  const gone = { ...control, effect: '0'.repeat(16), revision: '0'.repeat(8) }
  const previous = [
    record('d', control),
    record('c', divergence),
    record('b', detection),
    record('a', gone),
  ]
  assert.deepEqual(reasons(context, previous, [control, detection]), [
    ['a', 'without-current-proof'],
    ['c', 'result-changed'],
  ])
  assert.deepEqual(reasons(context, previous, [divergence]), [
    ['a', 'without-current-proof'],
    ['b', 'without-current-proof'],
    ['d', 'result-changed'],
  ])
})

test('a changed criterion outdates every record of its rule', async (t) => {
  const { context, control, divergence } = await setup(t, 'changed')
  assert.deepEqual(reasons(context, [record('a', control), record('b', divergence)], [control]), [
    ['a', 'criterion-revised'],
    ['b', 'criterion-revised'],
  ])
})

test('another revision and an unavailable source outdate a record', async (t) => {
  const { context, control } = await setup(t)
  const older = { ...control, revision: '1'.repeat(8) }
  assert.deepEqual(reasons(context, [record('a', older)], [control]), [['a', 'criterion-revised']])
  assert.deepEqual(reasons(context, [record('a', control, true)], [control]), [
    ['a', 'source-unavailable'],
  ])
})

test('a record with current proof is kept, and an outdated one names who decides', async (t) => {
  const { context, control, divergence } = await setup(t)
  assert.deepEqual(outdatedRecords(context, [record('a', control)], [proposal(control)]), [])
  const [changed] = outdatedRecords(context, [record('a', control)], [proposal(divergence)])
  assert.equal(changed?.responsible, 'qa-reservas')
  assert.match(changed?.nextStep ?? '', /Nada é removido/u)
})

test('a tag survives its text form and is refused when altered', async (t) => {
  const { control, divergence } = await setup(t)
  for (const tag of [control, divergence]) assert.deepEqual(parseTag(tagText(tag) + 'x'), tag)
  const text = tagText(control)
  for (const altered of [' ' + text, text.replace('test', 'rule'), text.slice(0, 20), ''])
    assert.equal(parseTag(altered), null)
})
