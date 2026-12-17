import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import { main } from '../../src/cli.js'
import type { AnalysisSnapshot } from '../../src/contracts/evidence.js'
import { read, save } from '../../src/core/persistence/json.js'
import { withRun } from '../../src/core/session/transaction.js'
import type { RunState } from '../../src/core/types.js'
import { plan } from '../../src/modules/planning.js'
import type { RiskInput } from '../../src/modules/planning/types.js'
import { present, runFixture } from '../support/fixtures.js'
import { editRisk, emptyListing, listed, planWorkspace } from '../support/product-map-plans.js'

/** Maximum UTF-16 length of a risk reason. */
const REASON_MAX = 4096
/** Maximum UTF-16 length of a risk title, area or source. */
const LABEL_MAX = 400
/** A single astral character that occupies two UTF-16 code units. */
const WIDE = '\u{1F9FE}'
/** Distinctive synthetic text that a rejection must never echo back. */
const MARKER = 'Overflowing-ledger-note-'

/** Synthetic text of exactly `size` UTF-16 units, built by repeating one character. */
function sized(size: number, unit = 'r') {
  return unit.repeat(size)
}

/** Synthetic text of `size` units whose last unit differs between variants. */
function lateVariant(size: number, last: string) {
  return sized(size - 1) + last
}

/** Text longer than `size` that starts with the marker, to prove inputs are not echoed. */
function marked(size: number) {
  return (MARKER + sized(size)).slice(0, size + 1)
}

/** Synthetic risk with valid defaults, overridden field by field. */
function risk(changes: RiskInput = {}): RiskInput {
  return { title: 'Invoice total drifts', reason: 'Totals diverge', area: 'Billing', ...changes }
}

/** Fresh authorized lab session driven only through the public CLI. */
function session(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'qa-planning-text-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  save(join(root, 'mission.json'), {
    ...{ authorized: true, environment: 'lab', url: 'http://127.0.0.1:3211' },
    ...{ mode: 'explore', prompt: 'Synthetic billing' },
  })
  const file = join(root, 'risks.json')
  return {
    plan: (risks: RiskInput[]) => {
      save(file, { auto: false, risks })
      return main(root, ['plan', file])
    },
    candidates: () => read<RunState>(join(root, '.qa', 'state.json')).candidates,
  }
}

/** Assert a rejection names the limit and never repeats the offending input. */
function limitError(limit: number) {
  return (error: unknown) => {
    assert.ok(error instanceof Error, 'Expected an Error')
    assert.match(error.message, new RegExp(String(limit)))
    assert.ok(!error.message.includes(MARKER), 'Rejection echoed the input')
    assert.ok(!error.message.includes(sized(64)), 'Rejection echoed the input')
    return true
  }
}

test('a reason at the exact limit survives the CLI and a reread in full', async (t) => {
  const qa = session(t)
  const reasons = [sized(REASON_MAX), WIDE.repeat(REASON_MAX / 2), sized(LABEL_MAX + 1)]
  await qa.plan(reasons.map((reason, i) => risk({ title: 'Risk ' + i, reason })))
  const stored = present(qa.candidates())
  assert.deepEqual(
    stored.map((item) => item.reason),
    reasons,
  )
  assert.equal(stored[1]?.reason.length, REASON_MAX)
})

test('reasons that differ only after the old cut stay distinct', async (t) => {
  const qa = session(t)
  const first = lateVariant(REASON_MAX, 'A')
  const second = lateVariant(REASON_MAX, 'B')
  await qa.plan([
    risk({ title: 'Tax rounding', reason: first }),
    risk({ title: 'Tax scale', reason: second }),
  ])
  assert.deepEqual(
    present(qa.candidates()).map((item) => item.reason),
    [first, second],
  )
})

test('labels at the exact limit are kept, including wide characters and a source', async (t) => {
  const qa = session(t)
  const title = WIDE.repeat(LABEL_MAX / 2)
  const area = sized(LABEL_MAX, 'a')
  const source = sized(LABEL_MAX, 's')
  await qa.plan([risk({ title, area, source }), risk({ title: 'No source' })])
  const [full, bare] = present(qa.candidates())
  assert.deepEqual([full?.title, full?.area, full?.source], [title, area, source])
  assert.equal(bare?.source, '')
})

test('surrounding whitespace is trimmed before the limit and redaction is kept', async (t) => {
  const qa = session(t)
  const padded = ' \n\t' + sized(REASON_MAX) + ' \r\n'
  const secret = 'Bearer abcdefghijklmnop0123456789 leaked in the note ' + sized(3000)
  await qa.plan([
    risk({ title: '  ' + sized(LABEL_MAX, 't') + '\t', reason: padded }),
    risk({ title: 'Credential in note', reason: secret }),
  ])
  const [trimmed, redacted] = present(qa.candidates())
  assert.equal(trimmed?.title, sized(LABEL_MAX, 't'))
  assert.equal(trimmed?.reason, sized(REASON_MAX))
  assert.ok(!redacted?.reason.includes('abcdefghijklmnop0123456789'))
  assert.match(redacted?.reason ?? '', /^\[REDACTED\] leaked in the note r{3000}$/)
})

test('each oversized field is rejected with its limit and without echoing input', async (t) => {
  const qa = session(t)
  const cases: [RiskInput, number][] = [
    [risk({ reason: marked(REASON_MAX) }), REASON_MAX],
    [risk({ reason: WIDE.repeat(REASON_MAX / 2) + 'x' }), REASON_MAX],
    [risk({ title: marked(LABEL_MAX) }), LABEL_MAX],
    [risk({ title: WIDE.repeat(LABEL_MAX / 2) + 'x' }), LABEL_MAX],
    [risk({ area: marked(LABEL_MAX) }), LABEL_MAX],
    [risk({ source: marked(LABEL_MAX) }), LABEL_MAX],
  ]
  for (const [input, limit] of cases) await assert.rejects(qa.plan([input]), limitError(limit))
  assert.equal(qa.candidates(), undefined)
})

test('one oversized risk in a batch leaves the stored plan untouched', async (t) => {
  const qa = session(t)
  await qa.plan([risk()])
  const before = qa.candidates()
  const batch = [
    risk({ title: 'Credit note skipped' }),
    risk({ title: 'Refund', reason: marked(REASON_MAX) }),
  ]
  await assert.rejects(qa.plan(batch), limitError(REASON_MAX))
  assert.deepEqual(qa.candidates(), before)
})

test('the first valid duplicate wins and long titles never collapse into one identity', async (t) => {
  const qa = session(t)
  const title = lateVariant(LABEL_MAX, 'X')
  const kept = lateVariant(REASON_MAX, '1')
  await qa.plan([
    risk({ title, reason: kept }),
    risk({ title: ' ' + title.toLowerCase() + ' ', reason: lateVariant(REASON_MAX, '2') }),
    risk({ title: lateVariant(LABEL_MAX, 'Y') }),
  ])
  const stored = present(qa.candidates())
  assert.deepEqual(
    stored.map((item) => [item.id, item.title, item.reason]),
    [
      ['R1', title, kept],
      ['R2', lateVariant(LABEL_MAX, 'Y'), 'Totals diverge'],
    ],
  )
  const collapsing = [
    risk({ title: lateVariant(LABEL_MAX + 1, 'P') }),
    risk({ title: lateVariant(LABEL_MAX + 1, 'Q') }),
  ]
  await assert.rejects(qa.plan(collapsing), limitError(LABEL_MAX))
  await assert.rejects(
    qa.plan([risk({ title, reason: marked(REASON_MAX) })]),
    limitError(REASON_MAX),
  )
  assert.deepEqual(qa.candidates(), stored)
})

/** Impact analysis with one change and the given generated risks. */
function analysis(risks: { id: string; title: string; reason: string }[]): AnalysisSnapshot {
  return {
    changes: [{ id: 'C1', source: 'billing', repository: 'app', status: 'modified', layer: 'api' }],
    risks: risks.map((item) => ({
      ...item,
      priority: 'high',
      changes: ['C1'],
      confidence: 'medium',
    })),
    gaps: [],
    provenance: { repositories: [] },
  }
}

test('oversized generated risks are skipped and counted as omitted', () => {
  const ctx = runFixture({
    mission: {
      authorized: true,
      environment: 'lab',
      ticket: { acceptanceCriteria: ['Totals match the invoice', sized(LABEL_MAX + 1, 'c')] },
    },
    state: {
      analysis: analysis([
        { id: 'I1', title: 'Late fee doubles', reason: sized(REASON_MAX + 1, 'q') },
        { id: 'I2', title: sized(LABEL_MAX + 1, 'h'), reason: 'Header overflow' },
        { id: 'I3', title: 'Credit limit ignored', reason: sized(REASON_MAX, 'q') },
      ]),
    },
  })
  const result = plan(ctx, {})
  assert.deepEqual(result.omitted, {
    criteria: 1,
    impact: 2,
    oversized: { criteria: 1, impact: 2 },
  })
  assert.deepEqual(
    present(ctx.state.candidates).map((item) => [item.origin, item.title, item.reason.length]),
    [
      ['ticket', 'Totals match the invoice', 'Critério de aceite declarado'.length],
      ['impact', 'Credit limit ignored', REASON_MAX],
    ],
  )
})

test('the generated criteria cap keeps counting the criteria beyond it', () => {
  const criteria = Array.from({ length: 14 }, (_, i) => 'Criterion ' + (i + 1))
  const ctx = runFixture({
    mission: { authorized: true, environment: 'lab', ticket: { acceptanceCriteria: criteria } },
  })
  assert.deepEqual(plan(ctx, {}).omitted, { criteria: 2, impact: 0 })
  assert.equal(present(ctx.state.candidates).length, 12)
})

test('a handoff tracks the full reason and turns stale on a change past the old cut', async (t) => {
  const workspace = await planWorkspace(t)
  const reason = lateVariant(REASON_MAX, 'A')
  const extra = risk({ title: 'Invoice archived twice', reason, priority: 'high' })
  await withRun(workspace.session.root, 'plan', (ctx) => plan(ctx, { auto: false, risks: [extra] }))
  const file = workspace.session.file
  const saved = present(read<RunState>(file).candidates).find((item) => item.id === 'R3')
  assert.equal(saved?.reason, reason)

  const receipt = await workspace.planHandoff({ risk: 'R3' })
  assert.ok(!JSON.stringify(receipt).includes(sized(64)), 'Receipt leaked the reason')
  const current = { ...emptyListing, plans: [listed('R3', receipt)] }
  assert.deepEqual(await workspace.planList(), current)

  const restore = editRisk(file, 'R3', () => ({ reason: lateVariant(REASON_MAX, 'B') }))
  assert.deepEqual(await workspace.planList(), { ...emptyListing, stale: 1 })
  await assert.rejects(workspace.planHandoff({ risk: 'R3' }))
  restore()
  assert.deepEqual(await workspace.planList(), current)
  assert.deepEqual(await workspace.planHandoff({ risk: 'R3' }), receipt)
})

test('a 914-unit reason preserves the final condition on reread', async (t) => {
  const qa = session(t)
  const tail = ' Only applies before confirmation.'
  const reason = sized(914 - tail.length) + tail
  await qa.plan([risk({ reason })])
  assert.equal(qa.candidates()?.[0]?.reason, reason)
})

test('a full input window distinguishes excess length from omitted tail entries', () => {
  const criteria = Array.from({ length: 13 }, (_, i) => (i === 1 ? sized(401) : 'Criterion ' + i))
  const ctx = runFixture({
    mission: { authorized: true, environment: 'lab', ticket: { acceptanceCriteria: criteria } },
  })
  const result = plan(ctx, {})
  assert.deepEqual(result.omitted, {
    criteria: 2,
    impact: 0,
    oversized: { criteria: 1, impact: 0 },
  })
  assert.equal(ctx.state.candidates?.length, 11)
  assert.equal(ctx.state.candidates?.at(-1)?.title, 'Criterion 11')
})

test('only oversized automatic suggestions explain why manual registration is needed', () => {
  const ctx = runFixture({
    mission: {
      authorized: true,
      environment: 'lab',
      ticket: { acceptanceCriteria: [marked(400)] },
    },
  })
  assert.throws(() => plan(ctx, {}), /limite de texto/)
  assert.equal(ctx.state.candidates, undefined)
})
