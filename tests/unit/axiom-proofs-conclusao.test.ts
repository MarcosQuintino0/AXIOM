import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'

import type {
  AgentCase,
  ProgramCheck,
  ProgramStep,
} from '../../src/modules/axiom/missions/agent-model.js'
import type { AttemptView, Effort } from '../../src/modules/axiom/missions/model.js'
import { comparison, planBlock } from '../../src/modules/axiom/views/mission-plan.js'
import {
  agentBench,
  double,
  investigate,
  observed,
  type Script,
  single,
} from '../support/agents.js'
import { view } from '../support/missions.js'

const [create, cancel] = single.steps
assert.ok(create && cancel)
const sale = 'venda1'
const refunds = (expected: number): ProgramCheck => ({ check: 'refund-count', sale, expected })
const written = (checks: ProgramCheck[], change: Partial<AgentCase> = {}): AgentCase => ({
  ...single,
  basis: 'FIN-018',
  checks,
  ...change,
})
const answer = (...cases: AgentCase[]) => ({ summary: 'Casos.', cases })

async function run(
  t: TestContext,
  cases: AgentCase[],
  { effort = 'light', ...script }: Script & { effort?: Effort } = {},
) {
  const { missions } = await agentBench(t, { plan: () => answer(...cases), ...script })
  const id = investigate(missions, effort)
  await missions.idle()
  return { missions, id, attempt: view(missions, id) }
}

/** The reviewer refuses only the results whose case starts with `prefix`. */
const refusing =
  (prefix: string): NonNullable<Script['judge']> =>
  (asked) => ({
    opinion: 'Parecer.',
    decisions: observed(asked).map(({ caseId }) => ({
      caseId,
      agrees: !caseId.startsWith(prefix),
      reason: 'O caso não mede a regra.',
    })),
  })

const statuses = (attempt: AttemptView) => attempt.cases.map((item) => item.status)

/* ------------------------------------------------------------- disagreement */

test('a reviewer that disagrees with its own approved case never approves', async (t) => {
  const { attempt } = await run(t, [single], {
    effort: 'moderate',
    challenge: () => answer(single),
    judge: refusing('RV'),
  })
  assert.equal(attempt.review, 'diverged')
  assert.equal(attempt.outcome, 'unknown')
  assert.deepEqual(statuses(attempt), ['passed'])
  assert.equal(attempt.reviewCases?.[0]?.status, 'unknown')
  assert.match(attempt.reviewCases[0].note, /não concordou: O caso não mede a regra/)
  assert.ok(attempt.limits.some((text) => /^RV-01.*O caso não mede a regra/.test(text)))
  assert.ok(attempt.events.some((event) => /^RV-01: O revisor não concordou/.test(event.text)))
})

test('a retest with a disagreement about a case of the reviewer prepares no note', async (t) => {
  let judged = 0
  const agree = refusing('nothing')
  const refuse = refusing('RV')
  const { missions, id } = await run(t, [single, double], {
    effort: 'moderate',
    judge: (asked) => (judged++ === 0 ? agree : refuse)(asked),
  })
  const report = missions.publication(id, 'report')
  assert.ok(report)
  missions.approve(report.id, report.digest, false)
  missions.install(id)
  const again = missions.retest(id, 2)
  await missions.idle()

  const attempt = view(missions, again)
  assert.deepEqual(statuses(attempt), ['passed', 'passed'])
  assert.equal(attempt.review, 'diverged')
  assert.equal(attempt.outcome, 'unknown')
  assert.equal(missions.publication(again, 'note'), undefined)
})

test('a proved failure survives a disagreement about another case, without confirmation', async (t) => {
  const { missions, id, attempt } = await run(t, [single, double], {
    effort: 'moderate',
    challenge: () => answer(single),
    judge: refusing('RV'),
  })
  assert.equal(attempt.outcome, 'failed')
  assert.equal(attempt.review, 'diverged')
  const text = missions.publication(id, 'report')?.text ?? ''
  assert.match(text, /Revisão: com divergência do revisor/)
  assert.match(text, /O caso não mede a regra/)
})

/* ------------------------------------------------------------------ support */

const twice: ProgramStep = { action: 'cancel-sale', sale, simultaneous: 2 }

test('an expectation against the rule never rejects a correct product', async (t) => {
  for (const effort of ['light', 'moderate'] as const) {
    const { missions, id, attempt } = await run(t, [written([refunds(2)])], {
      effort,
      challenge: () => answer(single),
    })
    assert.deepEqual(statuses(attempt), ['unknown'], effort)
    assert.equal(attempt.outcome, 'unknown')
    assert.notEqual(attempt.review, 'confirmed')
    assert.match(attempt.cases[0]?.note ?? '', /esperado "2" não é o que as regras pedem/)
    assert.equal(missions.publication(id, 'report'), undefined)
    // The raw comparison stays in the record.
    assert.equal(attempt.cases[0]?.results[0]?.status, 'failed')
  }
})

test('an expectation that describes the defect never approves it', async (t) => {
  const wrong = written([refunds(2)], { steps: [create, twice] })
  const { attempt } = await run(t, [single, wrong])
  assert.equal(attempt.cases[1]?.results[0]?.status, 'passed')
  assert.deepEqual(statuses(attempt), ['passed', 'unknown'])
  assert.equal(attempt.outcome, 'unknown')
})

test('the same wrong expectation in a case of the reviewer does not confirm', async (t) => {
  const wrong = written([refunds(2)], { steps: [create, twice] })
  const { attempt } = await run(t, [single], {
    effort: 'moderate',
    challenge: () => answer(wrong),
  })
  assert.equal(attempt.reviewCases?.[0]?.status, 'unknown')
  assert.equal(attempt.review, 'pending')
  assert.equal(attempt.outcome, 'unknown')
})

test('a wrong check does not hide a defect that another check of the case proves', async (t) => {
  const mixed = written([refunds(1), { check: 'credit-count', sale, expected: 2 }], {
    steps: [create, twice],
  })
  const { missions, id, attempt } = await run(t, [mixed])
  assert.equal(attempt.outcome, 'failed')
  assert.match(missions.publication(id, 'report')?.text ?? '', /Atenção: .*créditos no saldo/)
})

const side: AgentCase = {
  ...single,
  title: 'Busca em minúsculas',
  steps: [create, { action: 'edit-note', sale, note: 'Loja Sul' }],
  checks: [{ check: 'found-by-search', sale, text: 'loja sul', expected: true }],
}

test('a side defect outside of the cited rule is still a failure', async (t) => {
  const { attempt } = await run(t, [single, side])
  assert.deepEqual(statuses(attempt), ['passed', 'failed'])
  assert.equal(attempt.outcome, 'failed')
})

test('words that no rule defines in the history prove no defect', async (t) => {
  const words = (text: string): ProgramCheck => ({
    check: 'history-contains',
    sale,
    text,
    expected: true,
  })
  const guess = await run(t, [written([words('devolução')], { basis: 'FIN-031' })])
  assert.equal(guess.attempt.outcome, 'unknown')
  assert.match(guess.attempt.cases[0]?.note ?? '', /as regras não definem/)
  const named = await run(t, [
    written([words('Cancelamento'), words('estorno')], { basis: 'FIN-031' }),
  ])
  assert.equal(named.attempt.outcome, 'passed')
})

/** Asks for the refund again, which is what the limit of FIN-018 is about. */
const again = written(single.checks, { steps: [create, cancel, cancel] })
const unrelated: [string, AgentCase][] = [
  ['only the state', written([{ check: 'sale-state', sale, expected: 'cancelled' }])],
  ['the balance of a rule about requests', written([{ check: 'balance', sale, expected: 0 }])],
  ['the absence of a refund without a cancellation', written([refunds(0)], { steps: [create] })],
]
for (const [name, item] of unrelated)
  test(`checking ${name} does not approve, unless another case checks the rule`, async (t) => {
    const alone = await run(t, [item])
    assert.equal(alone.attempt.outcome, 'unknown')
    assert.match(alone.attempt.cases[0]?.note ?? '', /nenhum caso verificou o que FIN-018 pede/)
    const together = await run(t, [item, again])
    assert.deepEqual(statuses(together.attempt), ['passed', 'passed'])
    assert.equal(together.attempt.outcome, 'passed')
  })

/* ------------------------------------------- unsupported cases of the reviewer */

/** Class of a value shown as right or wrong in the plan. */
const coloured = /class="v2-(ok|off)"/

const wrongReview: [string, NonNullable<Script['judge']>][] = [
  ['agrees with', refusing('nothing')],
  ['dismisses', refusing('RV')],
]
for (const [name, judge] of wrongReview)
  test(`a wrong expectation that the reviewer ${name} is no defect and still blocks`, async (t) => {
    let challenges = 0
    const { missions, id } = await run(t, [single, double], {
      effort: 'moderate',
      challenge: () => answer(challenges++ === 0 ? double : written([refunds(2)])),
      judge: (asked) => (challenges === 1 ? refusing('nothing') : judge)(asked),
    })
    const report = missions.publication(id, 'report')
    assert.ok(report)
    missions.approve(report.id, report.digest, false)
    missions.install(id)
    const again = missions.retest(id, 2)
    await missions.idle()

    const attempt = view(missions, again)
    const [own] = attempt.reviewCases ?? []
    assert.ok(own)
    assert.equal(own.status, 'unknown')
    assert.match(own.note, /esperado "2" não é o que as regras pedem/)
    assert.match(own.note, /Os valores foram diferentes nas duas execuções/)
    assert.equal(own.note.includes('não concordou'), name === 'dismisses')
    // Both executions keep the difference that was read.
    assert.deepEqual(
      own.results.map((result) => [result.status, result.evidence.matches]),
      [
        ['failed', false],
        ['failed', false],
      ],
    )
    const told = attempt.limits.find((text) => text.startsWith('RV-01')) ?? ''
    assert.match(told, /^RV-01, caso do revisor, falhou na comparação, mas ficou sem conclusão: /)
    assert.equal(attempt.review, 'diverged')
    assert.equal(attempt.outcome, 'unknown')
    assert.equal(missions.publication(again, 'note'), undefined)
    // Neither the plan nor the page of the scenario colours it as right or wrong.
    const plan = planBlock({ ...attempt, cases: [] })
    assert.match(plan, /Inconclusivo/)
    assert.doesNotMatch(plan, coloured)
    assert.doesNotMatch(comparison(own), /v2-off/)
  })

test('a side defect that only the reviewer proves stays a failure, even when dismissed', async (t) => {
  const { attempt } = await run(t, [single], {
    effort: 'moderate',
    challenge: () => answer(side),
    judge: refusing('RV'),
  })
  const [own] = attempt.reviewCases ?? []
  assert.ok(own)
  assert.equal(own.status, 'failed')
  assert.equal(attempt.review, 'diverged')
  assert.equal(attempt.outcome, 'unknown')
  assert.ok(attempt.limits.some((text) => /^RV-01, caso do revisor, falhou: /.test(text)))
  assert.match(planBlock({ ...attempt, cases: [] }), coloured)
  assert.match(comparison(own), /v2-off/)
})
