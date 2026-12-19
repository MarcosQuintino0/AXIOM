import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import {
  ingestKnowledge,
  knowledgeHistory,
  type KnowledgeScope,
  type KnowledgeView,
  readKnowledge,
} from '../../src/context/knowledge/index.js'
import { importSprints, sprintItemId } from '../../src/context/knowledge/sprints.js'
import { importTickets, ruleStatus } from '../../src/context/knowledge/tickets.js'

const identity = { organization: 'example', product: 'billing', version: '2' }
const grant: KnowledgeScope = {
  ...identity,
  asOf: '2026-12-18',
  blind: false,
  sources: ['decisions', 'rules', 'sprints', 'zoho'],
}
const key = 'invoice.due-days'
const ids = (view: KnowledgeView) => view.items.map((item) => item.id).sort()

function workspace(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'qa sprints '))
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 3 }))
  return root
}

function item(itemId: string, value?: string) {
  return {
    itemId,
    itemName: `Invoice item ${itemId}`,
    description: 'Synthetic acceptance note for the invoice due date',
    ...(value && { requirement: { key, value } }),
  }
}

function envelope(revision: number, items: unknown[], day = '2026-12-10', id = 'sprint-42') {
  return {
    system: 'zoho-sprints-export',
    ...identity,
    day,
    id,
    revision,
    response: { status: 'success', items },
  }
}

test('an export becomes proposals and a replay is idempotent', (t) => {
  const root = workspace(t)
  const payload = envelope(1, [item('1001', '30'), item('1002'), item('1001', '30')])
  const first = importSprints(root, grant, 'sprints', payload)
  assert.equal(first.log.status, 'imported')
  assert.deepEqual(first.log.added, [
    sprintItemId('sprint-42', '1001', 1),
    sprintItemId('sprint-42', '1002', 1),
  ])
  assert.equal(first.log.duplicates, 1)
  assert.deepEqual(first.log.export, { id: 'sprint-42', revision: 1, day: '2026-12-10' })
  const stored = first.view.items.find((entry) => entry.id === 'sprints:sprint-42:1001:r1')
  assert.equal(stored?.kind, 'ticket')
  assert.equal(stored?.origin, 'zoho-sprints#sprint-42@r1/item/1001')
  assert.equal(stored?.validFrom, '2026-12-10')
  assert.ok(first.view.items.every((entry) => !entry.id.startsWith('zoho:')))
  const status = ruleStatus(first.view, key)
  assert.equal(status.state, 'proposed')
  assert.equal(status.current, undefined)
  assert.deepEqual(status.proposals, ['sprints:sprint-42:1001:r1'])

  const replay = importSprints(root, grant, 'sprints', payload)
  assert.equal(replay.log.status, 'unchanged')
  assert.deepEqual(replay.log.added, [])
  assert.equal(replay.view.revision, first.view.revision)
})

test('a new revision adds history and rival values stay a conflict without promotion', (t) => {
  const root = workspace(t)
  importSprints(root, grant, 'sprints', envelope(1, [item('1001', '30'), item('1002')]))
  const next = importSprints(
    root,
    grant,
    'sprints',
    envelope(2, [item('1001', '15')], '2026-12-12'),
  )
  assert.equal(next.log.status, 'imported')
  assert.deepEqual(ids(next.view), [
    'sprints:sprint-42:1001:r1',
    'sprints:sprint-42:1001:r2',
    'sprints:sprint-42:1002:r1',
  ])
  assert.deepEqual(next.view.conflicts, [
    { key, ids: ['sprints:sprint-42:1001:r1', 'sprints:sprint-42:1001:r2'] },
  ])
  const status = ruleStatus(next.view, key)
  assert.equal(status.state, 'proposed')
  assert.deepEqual(status.rules, [])
  assert.equal(knowledgeHistory(root, grant).length, 2)
})

test('a revision cannot be rewritten in place', (t) => {
  const root = workspace(t)
  importSprints(root, grant, 'sprints', envelope(1, [item('1001', '30')]))
  assert.throws(
    () => importSprints(root, grant, 'sprints', envelope(1, [item('1001', '45')])),
    /new export revision/,
  )
  const rival = envelope(1, [item('1001', '30'), item('1001', '45')])
  assert.throws(() => importSprints(root, grant, 'sprints', rival), /new export revision/)
})

test('an unavailable read keeps the stored history and reports the gap', (t) => {
  const root = workspace(t)
  importSprints(root, grant, 'sprints', envelope(1, [item('1001', '30')]))
  const missing = importSprints(root, grant, 'sprints', undefined)
  assert.equal(missing.log.status, 'unavailable')
  assert.equal(missing.log.export, undefined)
  assert.deepEqual(ids(missing.view), ['sprints:sprint-42:1001:r1'])
  assert.deepEqual(
    missing.view.gaps.filter((gap) => gap.source === 'sprints'),
    [{ source: 'sprints', reason: 'unavailable' }],
  )
  const response = { status: 'failure', code: 7601, message: 'busy' }
  const failed = { ...envelope(2, []), response }
  assert.equal(importSprints(root, grant, 'sprints', failed).log.status, 'unavailable')
  const restored = importSprints(root, grant, 'sprints', envelope(2, [item('1002')], '2026-12-11'))
  assert.ok(restored.view.gaps.every((gap) => gap.source !== 'sprints'))
})

test('validity follows the export day and the mission date', (t) => {
  const root = workspace(t)
  importSprints(root, grant, 'sprints', envelope(1, [item('1001', '30')]))
  assert.deepEqual(readKnowledge(root, { ...grant, asOf: '2026-12-09' }).items, [])
  assert.deepEqual(ids(readKnowledge(root, grant)), ['sprints:sprint-42:1001:r1'])
  assert.throws(
    () => importSprints(root, grant, 'sprints', envelope(2, [item('1001')], '2026-12-19')),
    /newer than the mission date/,
  )
})

test('revocation hides the source and blocks new synchronization', (t) => {
  const root = workspace(t)
  importSprints(root, grant, 'sprints', envelope(1, [item('1001', '30')]))
  const revoked = ingestKnowledge(root, grant, { items: [], revoked: ['sprints'] })
  assert.deepEqual(revoked.items, [])
  assert.ok(revoked.gaps.some((gap) => gap.source === 'sprints' && gap.reason === 'revoked'))
  assert.throws(
    () => importSprints(root, grant, 'sprints', envelope(2, [item('1002')])),
    /Revoked|hidden/,
  )
})

test('products, grants and Desk tickets stay isolated', (t) => {
  const root = workspace(t)
  importSprints(root, grant, 'sprints', envelope(1, [item('1001', '30')]))
  const desk = {
    system: 'zoho-desk-export',
    ...identity,
    exportedOn: '2026-12-10',
    tickets: [
      {
        ticket: 'T-1',
        revision: 1,
        modifiedOn: '2026-12-10',
        subject: 'Due date request',
        description: 'Synthetic Desk request',
      },
    ],
  }
  const tickets = importTickets(root, grant, 'zoho', desk)
  assert.deepEqual(ids(tickets.view), ['sprints:sprint-42:1001:r1', 'zoho:T-1:r1'])
  const other = { ...grant, product: 'ledger' }
  assert.deepEqual(readKnowledge(root, other).items, [])
  const narrow = { ...grant, sources: ['rules'] }
  assert.deepEqual(readKnowledge(root, narrow).items, [])
  assert.throws(() => importSprints(root, narrow, 'sprints', envelope(2, [])), /not authorized/)
  assert.throws(() => importSprints(root, other, 'sprints', envelope(2, [])), /another product/)
  const intoDesk = () => importSprints(root, grant, 'zoho', envelope(2, [item('1002')]))
  assert.throws(intoDesk, /another adapter/)
  assert.throws(() => importSprints(root, grant, 'sprints', desk), /Invalid knowledge fields/)
  assert.throws(
    () => importSprints(root, { ...grant, blind: true }, 'sprints', envelope(2, [])),
    /Blind/,
  )
})

test('malformed exports fail closed', (t) => {
  const root = workspace(t)
  const cases: [unknown, RegExp][] = [
    [{ ...envelope(1, []), system: 'zoho-desk-export' }, /Unsupported sprint export/],
    [envelope(1, [item('A-1')]), /Invalid sprint item ID/],
    [envelope(0, []), /Invalid sprint export revision/],
    [envelope(1, [], '2026-12-10', 'zoho:x'), /Invalid sprint export ID/],
    [{ ...envelope(1, []), response: { status: 'success' } }, /bounded sprint list/],
    [{ ...envelope(1, []), response: { status: 7 } }, /Invalid sprint response/],
    [envelope(1, [{ ...item('1001'), extra: true }]), /Invalid knowledge fields/],
    [{ ...envelope(1, []), version: '3' }, /another product or version/],
  ]
  for (const [payload, message] of cases)
    assert.throws(() => importSprints(root, grant, 'sprints', payload), message)
  assert.deepEqual(readKnowledge(root, grant).items, [])
})

test('unavailable exports still require the granted product and maximum IDs round-trip', (t) => {
  const root = workspace(t)
  const data = envelope(1, [item('1'.repeat(32))], '2026-12-12', 'a'.repeat(40))
  assert.throws(
    () =>
      importSprints(root, grant, 'sprints', {
        ...data,
        product: 'other',
        response: { status: 'down' },
      }),
    /product/,
  )
  const receipt = importSprints(root, grant, 'sprints', data)
  assert.equal(receipt.log.added.length, 1)
  assert.equal(importSprints(root, grant, 'sprints', data).log.status, 'unchanged')
})

test('a sprint revision fixes its complete membership and can only advance in order', (t) => {
  const root = workspace(t)
  const load = (rev: number, ids: string[], date = '2026-12-12') =>
    importSprints(
      root,
      grant,
      'sprints',
      envelope(
        rev,
        ids.map((id) => item(id)),
        date,
      ),
    )
  const first = load(1, ['1', '2'])
  assert.throws(
    () => importSprints(root, grant, 'sprints', envelope(2, [item('1')], '2026-12-13', 'other')),
    /separate source/,
  )
  assert.throws(() => load(1, ['1', '2', '3']), /membership/)
  assert.throws(() => load(1, ['1']), /membership/)
  assert.throws(() => load(1, []), /empty/)
  assert.equal(load(1, ['2', '1']).view.revision, first.view.revision)
  assert.throws(() => load(2, ['1'], '2026-12-11'), /order/)
  importSprints(root, grant, 'sprints', undefined)
  assert.throws(() => load(1, ['1', '2']), /newer/)
  assert.equal(load(2, ['1']).log.status, 'imported')
  assert.throws(() => load(1, ['1', '2']), /order/)
})
