import assert from 'node:assert/strict'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'

import { AgentFailure } from '../../src/modules/axiom/claude-agent.js'
import { marketSpace } from '../../src/modules/axiom/market.js'
import { operateMission } from '../../src/modules/axiom/mission-operations.js'
import { agentsFrom } from '../../src/modules/axiom/missions/agent-config.js'
import type { AgentCase } from '../../src/modules/axiom/missions/agent-model.js'
import {
  type AttemptView,
  Refusal,
  type ReviewState,
} from '../../src/modules/axiom/missions/model.js'
import { agentTeam } from '../../src/modules/axiom/missions/team.js'
import {
  agentBench,
  double,
  investigate,
  observed,
  type Script,
  single,
} from '../support/agents.js'
import { marketFolder } from '../support/axiom-market.js'
import { until, view } from '../support/missions.js'

test('a moderate investigation runs the cases of the agent and a real review', async (t) => {
  const { missions, calls, tasks } = await agentBench(t)
  const id = investigate(missions, 'moderate')
  await missions.idle()

  const attempt = view(missions, id)
  assert.deepEqual(tasks(), ['analyze', 'plan', 'assess', 'challenge', 'judge'])
  assert.equal(attempt.outcome, 'failed')
  assert.equal(attempt.review, 'confirmed')
  assert.deepEqual(
    attempt.cases.map((item) => [item.spec.id, item.spec.author, item.spec.title, item.status]),
    [
      ['CT-01', 'Executor 1', single.title, 'passed'],
      ['CT-02', 'Executor 1', double.title, 'failed'],
    ],
  )
  const failed = attempt.cases[1]?.results ?? []
  assert.deepEqual(
    failed.map((result) => [result.role, result.round]),
    [
      ['executor', 1],
      ['executor', 2],
      ['reviewer', 1],
    ],
  )
  for (const { evidence } of failed) {
    assert.match(evidence.expected, /solicitações de estorno: 1$/)
    assert.match(evidence.observed, /solicitações de estorno: 2$/)
  }
  assert.equal(new Set(failed.map((result) => result.evidence.subject)).size, 3)
  assert.equal(attempt.reviewCases?.[0]?.spec.id, 'RV-01')
  assert.equal(attempt.reviewCases[0].status, 'failed')
  assert.deepEqual(attempt.advice, [])
  assert.equal(attempt.question, undefined)
  assert.equal(attempt.turns?.length, 5)
  assert.equal(attempt.spentUsd?.toFixed(2), '0.05')
  const text = missions.publication(id, 'report')?.text ?? ''
  assert.match(text, /Dois cancelamentos ao mesmo tempo/)
  assert.match(text, /Pedidos de estorno não comprovam o recebimento de créditos/)

  const challenge = calls.find((call) => call.task === 'challenge')
  assert.ok(challenge)
  assert.equal(challenge.data['observacoes'], undefined)
  assert.doesNotMatch(challenge.context, new RegExp(`${double.title}|CT-0`))
  for (const call of calls) assert.doesNotMatch(call.context, /hazard|"retry"/)
})

test('the answer of an agent is stored word by word with its metadata', async (t) => {
  const analysis = '  Hipótese "crua"\n\n— sem edição, com erro de portugues.  '
  const { missions } = await agentBench(t, {
    analyze: () => ({
      analysis,
      impact: [{ from: 'A', to: 'B', reason: 'C', reach: 'outside' }],
      assignments: [{ executor: 1, focus: 'Tudo' }],
    }),
  })
  const id = investigate(missions, 'light')
  await missions.idle()

  const [turn] = view(missions, id).turns ?? []
  assert.equal((JSON.parse(turn?.text ?? '') as { analysis: string }).analysis, analysis)
  assert.equal(turn?.answer?.task === 'analyze' && turn.answer.analysis, analysis)
  assert.equal(turn?.model, 'claude-sintetico')
  assert.equal(turn.session, 'sessao-sintetica')
  assert.equal(turn.costUsd, 0.01)
  assert.equal(view(missions, id).review, 'none')
})

test('a heavy investigation asks both executors at the same time, each with its focus', async (t) => {
  let waiting = 0
  let release = () => {}
  const both = new Promise<void>((resolve) => (release = resolve))
  const { missions, calls } = await agentBench(t, {
    plan: async ({ data }) => {
      waiting += 1
      if (waiting === 2) release()
      await both
      const own = data['foco'] === 'Foco 1' ? single : double
      return { summary: 'Um caso.', cases: [own] }
    },
  })
  const id = investigate(missions, 'high')
  await missions.idle()

  const attempt = view(missions, id)
  assert.equal(calls[0]?.role, 'coordinator')
  assert.deepEqual(
    attempt.cases.map((item) => [item.spec.author, item.spec.title]),
    [
      ['Executor 1', single.title],
      ['Executor 2', double.title],
    ],
  )
  const readings = calls.filter((call) => call.task === 'assess')
  assert.deepEqual(
    readings.map((call) => observed(call).map((item) => item.caseId)),
    [['CT-01'], ['CT-02']],
  )
  assert.equal(attempt.outcome, 'failed')
  assert.equal(attempt.review, 'confirmed')
})

test('a refused answer is kept, corrected once and never replaced', async (t) => {
  let turn = 0
  const invalid = { summary: 'Plano.', cases: [{ ...single, basis: 'FIN-047' }] }
  const { missions, calls } = await agentBench(t, {
    plan: () => (++turn === 1 ? invalid : { summary: 'Corrigido.', cases: [single] }),
  })
  const id = investigate(missions, 'light')
  await missions.idle()

  const plans = (view(missions, id).turns ?? []).filter((entry) => entry.task === 'plan')
  assert.deepEqual(
    plans.map((entry) => entry.state),
    ['rejected', 'received'],
  )
  assert.match(plans[0]?.failure ?? '', /basis/)
  assert.deepEqual(JSON.parse(plans[0]?.text ?? ''), invalid)
  assert.match(calls.filter((call) => call.task === 'plan')[1]?.context ?? '', /respostaRecusada/)
  assert.equal(view(missions, id).outcome, 'passed')
})

test('two refused answers end the attempt without a simulated plan', async (t) => {
  const { missions, tasks } = await agentBench(t, { plan: () => ({ cases: [] }) })
  const id = investigate(missions, 'light')
  await missions.idle()

  const attempt = view(missions, id)
  assert.deepEqual(tasks(), ['analyze', 'plan', 'plan'])
  assert.equal(attempt.reason, 'agent-failed')
  assert.equal(attempt.outcome, 'unknown')
  assert.deepEqual(attempt.cases, [])
  assert.equal(missions.publication(id, 'report'), undefined)
})

test('a provider failure is visible and is not repeated', async (t) => {
  const { missions, tasks } = await agentBench(t, {
    analyze: () => {
      throw new AgentFailure('Sem autenticação.', 0)
    },
  })
  const id = investigate(missions, 'light')
  await missions.idle()

  const attempt = view(missions, id)
  assert.deepEqual(tasks(), ['analyze'])
  assert.equal(attempt.reason, 'agent-failed')
  assert.equal(attempt.turns?.[0]?.state, 'failed')
  assert.ok(attempt.limits.some((limit) => limit.includes('Sem autenticação.')))
})

test('an executor may only lower a result to unknown', async (t) => {
  const { missions } = await agentBench(t, {
    assess: (asked) => ({
      summary: 'Leitura.',
      readings: observed(asked).map(({ caseId }) => ({
        caseId,
        verdict: 'passed',
        explanation: 'A verificação estava errada.',
      })),
    }),
  })
  const id = investigate(missions, 'light')
  await missions.idle()

  const attempt = view(missions, id)
  assert.deepEqual(
    attempt.cases.map((item) => item.status),
    ['passed', 'unknown'],
  )
  assert.match(attempt.cases[1]?.note ?? '', /A verificação estava errada/)
  assert.equal(attempt.outcome, 'unknown')
})

test('a reviewer that disagrees leaves the failure without conclusion', async (t) => {
  const { missions } = await agentBench(t, {
    judge: (asked) => ({
      opinion: 'Não sustenta.',
      decisions: observed(asked).map(({ caseId }) => ({
        caseId,
        agrees: false,
        reason: 'A regra não cobre isso.',
      })),
    }),
  })
  const id = investigate(missions, 'moderate')
  await missions.idle()

  const attempt = view(missions, id)
  assert.equal(attempt.review, 'diverged')
  assert.equal(attempt.outcome, 'unknown')
  assert.match(attempt.cases[1]?.note ?? '', /A regra não cobre isso/)
  assert.equal(missions.publication(id, 'report'), undefined)
})

test('a failure found only by the reviewer never leaves the attempt approved', async (t) => {
  const { missions } = await agentBench(t, {
    plan: () => ({ summary: 'Só o caminho feliz.', cases: [single] }),
  })
  const id = investigate(missions, 'moderate')
  await missions.idle()

  const attempt = view(missions, id)
  assert.equal(attempt.cases[0]?.status, 'passed')
  assert.equal(attempt.review, 'diverged')
  assert.equal(attempt.outcome, 'unknown')
  assert.ok(attempt.limits.some((limit) => limit.startsWith('RV-01, caso do revisor, falhou')))
})

test('a reviewer without an answer leaves the review pending and keeps the proof', async (t) => {
  const { missions } = await agentBench(t, {
    judge: () => {
      throw new AgentFailure('Tempo esgotado.')
    },
  })
  const id = investigate(missions, 'moderate')
  await missions.idle()

  const attempt = view(missions, id)
  assert.equal(attempt.outcome, 'failed')
  assert.equal(attempt.review, 'pending')
  assert.equal(attempt.turns?.at(-1)?.costUsd, undefined)
})

const lost = () => {
  throw new AgentFailure('Tempo esgotado.')
}
/** Fails in every version, because the laboratory never asks for two refunds here. */
const failing: AgentCase = {
  ...single,
  checks: [{ check: 'refund-count', sale: 'venda1', expected: 2 }],
}
const ownFailure = () => ({ summary: 'Caso próprio.', cases: [failing] })
const unproved: {
  name: string
  script: Script
  refuse?: string
  review: ReviewState
  limit: RegExp
}[] = [
  {
    name: 'a reproduced failure without the final opinion',
    script: { challenge: ownFailure, judge: lost },
    review: 'diverged',
    limit: /^RV-01, caso do revisor, falhou/,
  },
  {
    name: 'a reproduced failure that the reviewer dismisses',
    script: {
      challenge: ownFailure,
      judge: (asked) => ({
        opinion: 'O meu caso estava errado.',
        decisions: observed(asked).map(({ caseId }) => ({
          caseId,
          agrees: !caseId.startsWith('RV'),
          reason: 'Leitura do revisor.',
        })),
      }),
    },
    review: 'diverged',
    limit: /^RV-01, caso do revisor, falhou/,
  },
  {
    name: 'an inconclusive case of the reviewer',
    script: {},
    refuse: ':RV-01:',
    review: 'pending',
    limit: /^RV-01, caso do revisor, ficou sem conclusão/,
  },
  {
    name: 'a reviewer lost before the final opinion',
    script: { judge: lost, challenge: () => ({ summary: 'Caso próprio.', cases: [single] }) },
    review: 'pending',
    limit: /^A revisão independente continua pendente/,
  },
  {
    name: 'a reviewer that never answered',
    script: { challenge: lost },
    review: 'pending',
    limit: /^A revisão independente continua pendente/,
  },
]
for (const { name, script, refuse, review, limit } of unproved) {
  const check = (attempt: AttemptView) => {
    assert.ok(attempt.cases.length > 0)
    assert.ok(attempt.cases.every((item) => item.status === 'passed'))
    assert.equal(attempt.outcome, 'unknown')
    assert.equal(attempt.review, review)
    assert.ok(attempt.limits.some((text) => limit.test(text)))
  }
  test(`${name} never approves an investigation`, async (t) => {
    const plan = () => ({ summary: 'Só o caminho feliz.', cases: [single] })
    const { missions } = await agentBench(t, { ...script, plan }, { refuse })
    const id = investigate(missions, 'moderate')
    await missions.idle()
    check(view(missions, id))
  })
  test(`${name} never prepares the note of a retest`, async (t) => {
    const { missions } = await agentBench(t, script, { refuse })
    const id = investigate(missions, 'moderate')
    await missions.idle()
    const report = missions.publication(id, 'report')
    assert.ok(report)
    missions.approve(report.id, report.digest, false)
    missions.install(id)
    const again = missions.retest(id, 2)
    await missions.idle()
    check(view(missions, again))
    assert.equal(missions.publication(again, 'note'), undefined)
  })
}

test('a restart asks again only for the answer that was lost', async (t) => {
  let plans = 0
  const { missions, open, tasks } = await agentBench(t, {
    plan: () => (++plans === 1 ? new Promise(() => {}) : { summary: 'Plano.', cases: [single] }),
  })
  const id = investigate(missions, 'light')
  await until(() => plans === 1)
  await missions.close()
  const restarted = open()
  await restarted.idle()

  assert.deepEqual(tasks(), ['analyze', 'plan', 'plan', 'assess'])
  assert.deepEqual(
    view(restarted, id).turns?.map((turn) => turn.state),
    ['received', 'interrupted', 'received', 'received'],
  )
  assert.equal(view(restarted, id).outcome, 'passed')
})

test('cancelling stops the call and nothing else is asked', async (t) => {
  let started = false
  const { missions, tasks } = await agentBench(t, {
    analyze: () => {
      started = true
      return new Promise(() => {})
    },
  })
  const id = investigate(missions, 'light')
  await until(() => started)
  missions.cancel(id)
  await missions.idle()

  assert.equal(view(missions, id).status, 'cancelled')
  assert.equal(view(missions, id).turns?.[0]?.state, 'interrupted')
  assert.deepEqual(tasks(), ['analyze'])
})

for (const effort of ['light', 'moderate', 'high', 'maximum'] as const) {
  test(`no cost or time ends a real investigation: ${effort}`, async (t) => {
    const day = 24 * 60 * 60_000
    let time = Date.parse('2026-01-01T00:00:00Z')
    const clock = () => time
    const { missions, calls } = await agentBench(
      t,
      {
        analyze: ({ data }) => {
          time += day
          const executors = Array.from({ length: Number(data['executores']) }, (_, index) => index)
          return {
            analysis: 'Uma análise longa.',
            impact: [{ from: 'A', to: 'B', reason: 'C', reach: 'direct' }],
            assignments: executors.map((index) => ({ executor: index + 1, focus: `F${index}` })),
          }
        },
      },
      { costUsd: 100, clock },
    )
    const id = investigate(missions, effort)
    await missions.idle()

    const attempt = view(missions, id)
    assert.equal(attempt.reason, '')
    assert.equal(attempt.outcome, 'failed')
    assert.ok(calls.length >= 3)
    for (const call of calls) assert.ok(!('budgetUsd' in call))
    assert.equal(attempt.spentUsd, calls.length * 100)
    assert.ok(attempt.usedMs >= day)
  })
}

test('a call without an informed cost makes the total unknown and stops nothing', async (t) => {
  const { missions, calls } = await agentBench(t, {}, { costUsd: 'unknown' })
  const id = investigate(missions, 'moderate')
  await missions.idle()

  const attempt = view(missions, id)
  assert.equal(calls.length, 5)
  assert.equal(attempt.reason, '')
  assert.ok(attempt.turns?.every((turn) => turn.costUsd === undefined))
  assert.ok(!('spentUsd' in attempt))
})

test('one unknown cost is never summed as zero', async (t) => {
  const { missions } = await agentBench(t, {
    judge: () => {
      throw new AgentFailure('Tempo esgotado.')
    },
  })
  const id = investigate(missions, 'moderate')
  await missions.idle()

  const attempt = view(missions, id)
  assert.equal(attempt.turns?.[0]?.costUsd, 0.01)
  assert.ok(!('spentUsd' in attempt))
})

test('a changed answer in the database is never used', async (t) => {
  let plans = 0
  const { missions, open, folder } = await agentBench(t, {
    plan: () => (++plans === 1 ? new Promise(() => {}) : { summary: 'P', cases: [single] }),
  })
  const id = investigate(missions, 'light')
  await until(() => plans === 1)
  await missions.close()
  const db = new DatabaseSync(join(folder, 'missions.db'))
  db.exec("UPDATE turns SET text=replace(text,'duas','três') WHERE task='analyze'")
  db.close()
  const restarted = open()
  await restarted.idle()

  assert.equal(view(restarted, id).reason, 'agent-failed')
  assert.equal(view(restarted, id).turns?.[0]?.answer, undefined)
  assert.equal(plans, 1)
})

test('the retest repeats the same cases on the corrected version', async (t) => {
  const { missions, calls } = await agentBench(t)
  const id = investigate(missions, 'moderate')
  await missions.idle()
  const report = missions.publication(id, 'report')
  assert.ok(report)
  missions.approve(report.id, report.digest, false)
  missions.install(id)
  calls.length = 0
  const again = missions.retest(id, 2)
  await missions.idle()

  const attempt = view(missions, again)
  assert.deepEqual(
    calls.map((call) => call.task),
    ['assess', 'challenge', 'judge'],
  )
  assert.equal(attempt.version, '4.18.3')
  assert.equal(attempt.outcome, 'passed')
  assert.equal(attempt.review, 'confirmed')
  assert.equal(missions.publication(again, 'note'), undefined)
})

test('a light investigation may receive a real reviewer afterwards', async (t) => {
  const { missions, calls } = await agentBench(t)
  const id = investigate(missions, 'light')
  await missions.idle()
  missions.read(id)
  assert.ok(view(missions, id).readAt)
  calls.length = 0
  assert.throws(() => missions.raise(id, 'simulated'))
  assert.throws(() => missions.raise(id, 'codex'))
  assert.equal(calls.length, 0)
  assert.ok(view(missions, id).readAt)
  missions.raise(id, 'claude')
  await missions.idle()

  assert.deepEqual(
    calls.map((call) => call.task),
    ['challenge', 'judge'],
  )
  assert.equal(view(missions, id).review, 'confirmed')
  assert.equal(view(missions, id).readAt, undefined)
})

test('real agents need both switches of the operator', async (t) => {
  assert.equal(agentsFrom({}), undefined)
  assert.equal(agentsFrom({ AXIOM_AGENTS: '1' }), undefined)
  assert.equal(agentsFrom({ AXIOM_REAL_MISSIONS: '1' }), undefined)
  const both = { AXIOM_AGENTS: '1', AXIOM_REAL_MISSIONS: '1' }
  assert.deepEqual(Object.keys(agentsFrom(both) ?? {}), ['ask'])
  // The limit of older versions has no effect, whatever its value.
  for (const value of ['1.5', '0', '21', 'muito']) {
    const agents = agentsFrom({ ...both, AXIOM_MISSION_MAX_USD: value })
    assert.deepEqual(Object.keys(agents ?? {}), ['ask'])
  }

  const { missions, open } = await agentBench(t)
  assert.equal(missions.realAgents, true)
  await missions.close()
  const disabled = open(false)
  assert.equal(disabled.realAgents, undefined)
  const [arrival] = disabled.receive('one')
  assert.throws(() => disabled.start(arrival?.id ?? '', 1, agentTeam('light')), Refusal)
})

test('the simulation passes the real agents only with the permission of the operator', async (t) => {
  const agents = agentsFrom({ AXIOM_AGENTS: '1', AXIOM_REAL_MISSIONS: '1' })
  assert.ok(agents)
  for (const allowAssistant of [true, false]) {
    const folder = marketFolder(t)
    const market = marketSpace({ folder, allowAssistant, delay: 0, agents })
    assert.equal(market.options.desk?.realAgents !== undefined, allowAssistant)
    assert.ok(market.options.failures)
    await market.close()
  }
})

test('the form chooses the mode and marks a result as read once', async (t) => {
  const { missions } = await agentBench(t)
  const [arrival] = missions.receive('one')
  const start = { op: 'mission-start', id: arrival?.id ?? '', expected: '1', effort: 'moderate' }
  const send = (fields: Record<string, string>) =>
    operateMission(missions, new URLSearchParams(fields))
  assert.throws(() => send({ ...start, mode: 'real' }), Refusal)
  send({ ...start, mode: 'agents' })
  const id = missions.attempts()[0]?.id ?? ''
  assert.equal(view(missions, id).team.mode, 'agents')
  assert.ok(view(missions, id).team.roles.every((role) => role.client === 'claude'))
  assert.throws(() => send({ op: 'mission-reviewed', id }), Refusal)
  await missions.idle()
  send({ op: 'mission-reviewed', id })
  const { readAt } = view(missions, id)
  assert.ok(readAt)
  send({ op: 'mission-reviewed', id })
  assert.equal(missions.attempts()[0]?.readAt, readAt)
})
