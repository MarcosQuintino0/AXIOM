import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import {
  accessCommand,
  parseAccessMatrix,
  planAccess,
} from '../../src/modules/automation/access/index.js'

type Item = Record<string, unknown>

function operation(extra: Item = {}): Item {
  return {
    id: 'edit',
    endpoint: 'PUT /orders/{id}',
    effect: 'write',
    credentials: 'header',
    csrf: 'no',
    ownerships: ['own', 'other'],
    ...extra,
  }
}

function decision(extra: Item = {}): Item {
  return {
    operation: 'edit',
    profile: 'client',
    ownership: 'other',
    session: 'valid',
    decision: 'deny',
    rule: 'R-04',
    revision: '2',
    source: 'Order rules',
    approval: { status: 'approved', approvedBy: 'DEC-4' },
    expected: { status: 409, observable: 'The order does not change.' },
    ...extra,
  }
}

function matrix(extra: Item = {}): Item {
  return {
    schema: 1,
    revision: '1',
    operations: [operation()],
    profiles: [{ id: 'client' }],
    sessions: ['valid'],
    decisions: [decision({ ownership: 'own', decision: 'allow' }), decision()],
    ...extra,
  }
}

const plan = (extra: Item = {}, previous?: Item) =>
  planAccess(parseAccessMatrix(matrix(extra)), previous && parseAccessMatrix(previous))

function caseOf(result: ReturnType<typeof plan>, id: string) {
  const found = result.cases.find((item) => item.id === id)
  assert.ok(found, 'missing case ' + id)
  return found
}

const codes = (result: ReturnType<typeof plan>) => result.conflicts.map((item) => item.code)

test('a fully decided matrix is complete but never accepted', () => {
  const result = plan()
  assert.equal(result.kind, 'automation-access-plan')
  assert.equal(result.status, 'complete')
  assert.equal(result.acceptance, 'not-granted')
  assert.deepEqual(result.counts, {
    planned: 2,
    missing: 0,
    unknown: 0,
    excluded: 0,
    conflicts: 0,
  })
  const denied = caseOf(result, 'edit.client.other.valid')
  assert.equal(denied.expected?.status, 409)
  assert.equal(denied.endpoint, 'PUT /orders/{id}')
  assert.match(denied.definition, /^[0-9a-f]{64}$/)
  assert.deepEqual(denied.requiresProof, [
    'before',
    'after',
    'same-entity',
    'independent-read',
    'no-protected-content',
  ])
  assert.deepEqual(caseOf(result, 'edit.client.own.valid').requiresProof, ['readback'])
  assert.ok(result.omittedSessions.includes('expired'))
  assert.equal(result.changes, undefined)
})

test('a denied read asks only for absent protected content', () => {
  const result = plan({ operations: [operation({ effect: 'read' })] })
  assert.deepEqual(caseOf(result, 'edit.client.other.valid').requiresProof, [
    'no-protected-content',
  ])
  assert.deepEqual(caseOf(result, 'edit.client.own.valid').requiresProof, [])
})

test('missing, pending, undecided and status-less decisions never become planned', () => {
  const missing = plan({ decisions: [] })
  assert.equal(missing.status, 'review')
  assert.equal(missing.counts.missing, 2)
  assert.equal(missing.counts.planned, 0)
  const first = caseOf(missing, 'edit.client.other.valid')
  assert.equal(first.decision, undefined)
  assert.equal(first.expected, undefined)
  assert.deepEqual(first.requiresProof, [])

  const variants: Item[] = [
    { decision: 'undecided' },
    { approval: { status: 'pending' } },
    { expected: undefined },
    { expected: { observable: 'Refused.' } },
  ]
  for (const variant of variants) {
    const given = Object.entries(decision(variant)).filter(([, value]) => value !== undefined)
    const entry = Object.fromEntries(given)
    const result = plan({ decisions: [entry] })
    const found = caseOf(result, 'edit.client.other.valid')
    assert.equal(found.status, 'unknown')
    assert.equal(found.questions.length, 1)
    assert.equal(found.expected?.status, undefined)
    assert.equal(result.status, 'review')
  }
})

test('repeated and contradictory decisions block the plan', () => {
  const duplicate = plan({ decisions: [decision(), decision()] })
  assert.deepEqual(codes(duplicate), ['duplicate'])
  assert.equal(duplicate.status, 'blocked')
  const contradiction = plan({ decisions: [decision(), decision({ decision: 'allow' })] })
  assert.deepEqual(codes(contradiction), ['contradiction'])
  const found = caseOf(contradiction, 'edit.client.other.valid')
  assert.equal(found.status, 'unknown')
  assert.equal(found.expected, undefined)
})

test('anonymous callers have no session and no ownership', () => {
  const result = plan({
    profiles: [{ id: 'visitor', anonymous: true }, { id: 'client' }],
    sessions: ['absent', 'valid'],
    decisions: [],
  })
  assert.deepEqual(
    result.cases.map((item) => item.id),
    ['edit.client.other.valid', 'edit.client.own.valid', 'edit.visitor.not-applicable.absent'],
  )
  assert.equal(result.counts.excluded, 7)
  assert.ok(result.excluded.every((item) => item.kind === 'structural' && item.reason))
  const named = plan({
    profiles: [{ id: 'visitor', anonymous: true }, { id: 'client' }],
    sessions: ['absent', 'valid'],
    decisions: [decision({ profile: 'visitor', ownership: 'own', session: 'absent' })],
  })
  assert.deepEqual(codes(named), ['unused-decision'])
})

test('a public operation without anonymous profile is blocked, not silently empty', () => {
  const result = plan({ operations: [operation({ credentials: 'none' })], decisions: [] })
  assert.deepEqual(codes(result), ['no-cases'])
  assert.equal(result.status, 'blocked')
})

test('written exclusions need to match and never hide a decision', () => {
  const rule = {
    operation: 'edit',
    profile: '*',
    ownership: 'own',
    session: '*',
    reason: 'Covered elsewhere.',
  }
  const excluded = plan({ notApplicable: [rule], decisions: [decision()] })
  assert.equal(excluded.status, 'complete')
  assert.equal(excluded.excluded[0]?.reason, 'Covered elsewhere.')
  assert.equal(excluded.excluded[0]?.kind, 'declared')

  const hiding = plan({ notApplicable: [rule] })
  assert.deepEqual(codes(hiding), ['excluded-decision'])
  assert.equal(caseOf(hiding, 'edit.client.own.valid').status, 'planned')

  const stale = plan({ notApplicable: [{ ...rule, operation: 'gone' }] })
  assert.deepEqual(codes(stale), ['unused-exclusion'])
  assert.throws(() => plan({ notApplicable: [{ ...rule, reason: '' }] }), /reason/)
})

test('CSRF conditions exist only for cookie credentials', () => {
  const cookie = plan({ operations: [operation({ credentials: 'cookie', csrf: 'yes' })] })
  assert.equal(cookie.cases.length, 6)
  assert.ok(cookie.cases.some((item) => item.csrf === 'invalid'))
  assert.equal(codes(cookie).filter((code) => code === 'unused-decision').length, 2)

  const header = plan({ operations: [operation({ csrf: 'unknown' })] })
  assert.equal(header.status, 'complete')
  assert.ok(header.cases.every((item) => item.csrf === undefined))

  const unsure = plan({ operations: [operation({ credentials: 'cookie', csrf: 'unknown' })] })
  assert.equal(unsure.status, 'review')
  assert.equal(unsure.operations[0]?.questions.length, 1)

  const wrong = plan({ operations: [operation({ csrf: 'yes' })] })
  assert.deepEqual(codes(wrong), ['csrf-without-cookie'])
})

test('ended, timed and cookie sessions declare their own proofs', () => {
  const cookieAttributes = { attributes: ['Secure', 'HttpOnly'], approvedBy: 'DEC-7' }
  const result = plan({
    operations: [
      operation({ effect: 'read', credentials: 'cookie', ownerships: ['own'], cookieAttributes }),
    ],
    sessions: ['valid', 'expired', 'not-yet-valid', 'revoked', 'logged-out'],
    decisions: [
      decision({ ownership: 'own', decision: 'allow' }),
      decision({ ownership: 'own', session: 'logged-out' }),
      decision({ ownership: 'own', session: 'revoked', decision: 'allow' }),
      decision({ ownership: 'own', session: 'expired' }),
    ],
  })
  const valid = caseOf(result, 'edit.client.own.valid')
  assert.deepEqual(valid.requiresProof, ['cookie-attributes'])
  assert.deepEqual(valid.cookieAttributes, ['HttpOnly', 'Secure'])
  assert.deepEqual(caseOf(result, 'edit.client.own.logged-out').requiresProof, [
    'no-protected-content',
    'session-worked-before-end',
    'session-refused-after-end',
  ])
  assert.deepEqual(caseOf(result, 'edit.client.own.revoked').requiresProof, [
    'session-worked-before-end',
  ])
  const expired = caseOf(result, 'edit.client.own.expired')
  assert.ok(expired.requiresProof.includes('controlled-clock'))
  assert.match(expired.questions.join(), /relógio/)
  assert.equal(caseOf(result, 'edit.client.own.not-yet-valid').questions.length, 2)
})

test('output is independent of input order and definitions follow decisions', () => {
  const profiles = [{ id: 'client' }, { id: 'admin' }]
  const decisions = [decision(), decision({ ownership: 'own' })]
  const first = plan({ profiles, decisions })
  const second = plan({
    profiles: [...profiles].reverse(),
    decisions: [...decisions].reverse(),
    operations: [operation({ ownerships: ['other', 'own'] })],
  })
  assert.deepEqual(second, first)
  const changed = plan({ profiles, decisions: [decision({ revision: '3' }), decisions[1]] })
  const id = 'edit.client.other.valid'
  assert.notEqual(caseOf(changed, id).definition, caseOf(first, id).definition)
  const same = 'edit.client.own.valid'
  assert.equal(caseOf(changed, same).definition, caseOf(first, same).definition)
})

test('comparison flags opened and removed refusals only', () => {
  const previous = matrix({ revision: '0', decisions: [decision()] })
  const opened = plan({ decisions: [decision({ decision: 'allow' })] }, previous)
  assert.equal(opened.changes?.previousRevision, '0')
  assert.deepEqual(opened.changes?.changed, [
    { id: 'edit.client.other.valid', before: ['deny'], after: ['allow'], needsReview: true },
  ])

  const removed = plan({ decisions: [decision({ ownership: 'own' })] }, previous)
  assert.equal(removed.changes?.removed[0]?.needsReview, true)
  assert.equal(removed.changes?.added[0]?.needsReview, false)
  assert.equal(removed.status, 'review')

  const reworded = plan({ decisions: [decision({ source: 'New page' })] }, previous)
  assert.equal(reworded.changes?.changed[0]?.needsReview, false)
  const equal = plan({ decisions: [decision()] }, previous)
  assert.deepEqual(equal.changes?.changed, [])
})

test('invalid and secret-looking input is refused without echoing it', () => {
  const invalid: [Item, RegExp][] = [
    [{ schema: 2 }, /schema/],
    [{ sessions: [] }, /empty/],
    [{ sessions: ['valid', 'valid'] }, /repeated/],
    [{ profiles: [] }, /empty/],
    [{ profiles: [{ id: 'Client' }] }, /lowercase/],
    [{ profiles: [{ id: 'client', anonymous: 'no' }] }, /true or false/],
    [{ operations: [operation(), operation()] }, /repeated/],
    [{ operations: [operation({ endpoint: 'PUT /orders?x=1' })] }, /METHOD/],
    [{ operations: [operation({ cookieAttributes: {} })] }, /require cookie/],
    [{ decisions: [decision({ profile: '*' })] }, /lowercase/],
    [{ decisions: [decision({ approval: { status: 'approved' } })] }, /approvedBy/],
    [{ decisions: [decision({ approval: { status: 'pending', approvedBy: 'x' } })] }, /pending/],
    [{ decisions: [decision({ expected: { status: 99, observable: 'x' } })] }, /100 to 599/],
    [{ decisions: [[[[[[[[[['deep']]]]]]]]]] }, /nested/],
  ]
  for (const [extra, message] of invalid) assert.throws(() => plan(extra), message)

  const opaque = 'a1'.repeat(20)
  const secrets = ['Bearer abc.def', 'senha: hunter2', 'session=abc123', opaque]
  for (const value of secrets) {
    assert.throws(
      () => plan({ decisions: [decision({ source: value })] }),
      (error: Error) => /secret/.test(error.message) && !error.message.includes(value),
    )
  }
  assert.throws(() => plan({ [opaque]: 1 }), /secret/)
})

test('oversized matrices are refused instead of truncated', () => {
  const operations = Array.from({ length: 100 }, (_, index) => operation({ id: 'op-' + index }))
  const profiles = Array.from({ length: 20 }, (_, index) => ({ id: 'p-' + index }))
  const sessions = ['valid', 'expired']
  assert.throws(() => plan({ operations, profiles, sessions }), /5000 combinations/)
})

test('the command reads only local matrices under the QA root', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'qa-access-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  writeFileSync(join(root, 'matrix.json'), JSON.stringify(matrix()))
  writeFileSync(join(root, 'old.json'), JSON.stringify(matrix({ revision: '0' })))
  writeFileSync(join(root, 'twice.json'), '{"schema":1,"schema":1}')

  const alone = await accessCommand(root, ['plan', 'matrix.json'])
  assert.equal(alone.changes, undefined)
  const compared = await accessCommand(root, ['plan', 'matrix.json', '--previous', 'old.json'])
  assert.equal(compared.changes?.previousRevision, '0')
  await assert.rejects(accessCommand(root, ['run', 'matrix.json']), /Expected automation access/)
  await assert.rejects(accessCommand(root, ['plan']), /Expected automation access/)
  await assert.rejects(accessCommand(root, ['plan', 'matrix.json', '--x', 'y']), /Expected/)
  await assert.rejects(accessCommand(root, ['plan', 'twice.json']), /Repeated/)
  await assert.rejects(accessCommand(root, ['plan', '../matrix.json']), /relative/)
})

test('asks for review when a read becomes a write with the same decision', () => {
  const result = plan({}, matrix({ operations: [operation({ effect: 'read' })] }))
  assert.equal(result.changes?.changed.length, 2)
  assert.ok(result.changes?.changed.every((item) => item.needsReview))
  assert.equal(result.status, 'review')
})
