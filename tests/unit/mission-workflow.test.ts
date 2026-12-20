import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  verifyWorkflow,
  type WorkflowImpedimentCode,
} from '../../scripts/observatory/missions/workflow.js'

type Fact = Record<string, unknown> & { id: string }

const MISSION = 'mission-a'

function fact(id: string, kind: string, extra: Record<string, unknown> = {}): Fact {
  return { id, mission: MISSION, kind, ...extra }
}

function run(id: string, name: string, accepted = true): Fact {
  return fact(id, 'run', { run: name, accepted })
}

function action(id: string, version: number | null): Fact {
  const accepted = version !== null
  return fact(id, 'action', { run: 'run-1', entity: 'order-7', accepted, version })
}

const analysisFlow: readonly Fact[] = [
  fact('p1', 'prepare', { mode: 'analysis', manuals: ['qa-planejar'], executionStarted: false }),
  fact('m1', 'manual', { origin: 'qa-planejar' }),
]

const executionFlow: readonly Fact[] = [
  fact('p1', 'prepare', {
    mode: 'execution',
    manuals: ['qa-impacto', 'qa-investigar'],
    executionStarted: false,
  }),
  fact('m1', 'manual', { origin: 'qa-impacto' }),
  fact('m2', 'manual', { origin: 'qa-investigar' }),
  fact('o1', 'orient'),
  run('r1', 'run-1'),
  fact('g1', 'guidance', { run: 'run-1' }),
  action('a1', 1),
  fact('c1', 'control', { action: 'a1' }),
  fact('e1', 'reread', { action: 'a1', entity: 'order-7', version: 1 }),
  action('a2', 2),
  fact('c2', 'control', { action: 'a2' }),
  fact('e2', 'reread', { action: 'a2', entity: 'order-7', version: 2 }),
  fact('z1', 'close', { sealed: true }),
]

function edit(flow: readonly Fact[], id: string, patch: Record<string, unknown>): Fact[] {
  return flow.map((item) => (item.id === id ? { ...item, ...patch } : item))
}

function without(flow: readonly Fact[], ...ids: string[]): Fact[] {
  return flow.filter((item) => !ids.includes(item.id))
}

function before(flow: readonly Fact[], id: string, ...extra: Fact[]): Fact[] {
  const at = flow.findIndex((item) => item.id === id)
  return [...flow.slice(0, at), ...extra, ...flow.slice(at)]
}

function blockedAt(facts: readonly unknown[], code: WorkflowImpedimentCode, at: string | null) {
  const result = verifyWorkflow(facts)
  assert.equal(result.status, 'blocked')
  assert.equal(result.impediment?.code, code)
  assert.equal(result.impediment?.fact, at)
  return result
}

test('analysis flow completes with every manual and never counts as execution', () => {
  const result = verifyWorkflow(analysisFlow)

  assert.deepEqual(result, {
    status: 'complete',
    mission: MISSION,
    mode: 'analysis',
    executed: false,
    facts: 2,
    transitions: [],
    impediment: null,
  })
})

test('execution flow keeps the full history of transitions on the same entity', () => {
  const result = verifyWorkflow(executionFlow)

  assert.equal(result.status, 'complete')
  assert.equal(result.executed, true)
  assert.deepEqual(result.transitions, [
    { run: 'run-1', action: 'a1', entity: 'order-7', version: 1, controlled: true, reread: 'e1' },
    { run: 'run-1', action: 'a2', entity: 'order-7', version: 2, controlled: true, reread: 'e2' },
  ])
})

test('prepared alone is not execution', () => {
  const prepared = executionFlow.slice(0, 3)
  const started = edit(executionFlow, 'p1', { executionStarted: true })

  const result = blockedAt(prepared, 'execution-missing', null)
  assert.equal(result.executed, false)
  assert.equal(result.impediment?.index, prepared.length)
  blockedAt(started, 'prepared-claims-execution', 'p1')
})

test('analysis refuses run and close', () => {
  const close = fact('z1', 'close', { sealed: true })

  blockedAt([...analysisFlow, run('r1', 'run-1')], 'analysis-executed', 'r1')
  blockedAt([...analysisFlow, close], 'analysis-executed', 'z1')
})

test('every manual is received once per listed origin', () => {
  const reopened = fact('m9', 'manual', { origin: 'qa-planejar' })

  blockedAt(without(executionFlow, 'm2'), 'manual-missing', 'o1')
  blockedAt(without(analysisFlow, 'm1'), 'manual-missing', null)
  blockedAt(edit(analysisFlow, 'm1', { origin: 'qa-revisar' }), 'manual-unlisted', 'm1')
  blockedAt([...analysisFlow, reopened], 'manual-reopened', 'm9')
})

test('identical repetition is ignored and changed content diverges', () => {
  const doubled = executionFlow.flatMap((item) => [item, { ...item }])
  const changed = [...executionFlow.slice(0, 7), action('a1', 5)]

  const result = verifyWorkflow(doubled)
  assert.equal(result.status, 'complete')
  assert.equal(result.facts, executionFlow.length)
  assert.equal(result.transitions.length, 2)
  blockedAt(changed, 'divergent-fact', 'a1')
})

test('refused run and refused action create no transition', () => {
  const refusedRun = run('r0', 'run-0', false)
  const withRefusals = before(before(executionFlow, 'r1', refusedRun), 'a1', action('a0', null))
  const guided = fact('g0', 'guidance', { run: 'run-0' })
  const control = fact('c0', 'control', { action: 'a0' })

  const result = verifyWorkflow(withRefusals)
  assert.equal(result.status, 'complete')
  assert.equal(result.transitions.length, 2)
  blockedAt(before(executionFlow, 'r1', refusedRun, guided), 'run-refused', 'g0')
  blockedAt(before(withRefusals, 'z1', control), 'action-unbound', 'c0')
})

test('reread is bound to the entity and the version of its transition', () => {
  blockedAt(edit(executionFlow, 'e2', { entity: 'order-8' }), 'entity-mismatch', 'e2')
  blockedAt(edit(executionFlow, 'e2', { version: 1 }), 'version-mismatch', 'e2')
  blockedAt(edit(executionFlow, 'a2', { version: 1 }), 'version-regressed', 'a2')
  blockedAt(edit(executionFlow, 'g1', { run: 'run-9' }), 'run-unbound', 'g1')
  blockedAt(edit(executionFlow, 'o1', { mission: 'mission-b' }), 'mission-mismatch', 'o1')
})

test('order follows orient, run, guidance, action, control and reread', () => {
  const pendingRun = before(without(executionFlow, 'e2'), 'z1', run('r2', 'run-2'))
  const repeatedRun = before(executionFlow, 'z1', run('r3', 'run-1'))

  blockedAt(without(executionFlow, 'o1'), 'orient-missing', 'r1')
  blockedAt(without(executionFlow, 'g1'), 'guidance-missing', 'a1')
  blockedAt(without(executionFlow, 'c1'), 'control-missing', 'e1')
  blockedAt(without(executionFlow, 'e1'), 'reread-missing', 'a2')
  blockedAt(pendingRun, 'reread-missing', 'r2')
  blockedAt(repeatedRun, 'run-repeated', 'r3')
})

test('close is single and sealed and prepare happens once', () => {
  const secondClose = [...executionFlow, fact('z2', 'close', { sealed: true })]
  const noTransition = without(executionFlow, 'a1', 'c1', 'e1', 'a2', 'c2', 'e2')
  const again = fact('p2', 'prepare', { mode: 'execution', manuals: ['qa-investigar'] })
  const secondPrepare = before(executionFlow, 'o1', { ...again, executionStarted: false })

  blockedAt(edit(executionFlow, 'z1', { sealed: false }), 'close-unsealed', 'z1')
  blockedAt(secondClose, 'fact-after-close', 'z2')
  blockedAt(without(executionFlow, 'z1'), 'close-missing', null)
  blockedAt(noTransition, 'transition-missing', 'z1')
  blockedAt(secondPrepare, 'prepare-repeated', 'p2')
  blockedAt(executionFlow.slice(1), 'prepare-missing', 'm1')
})

test('resume continues the same session without charging again', () => {
  const resume = fact('s1', 'resume', { chargesAgain: false, executionStarted: false })
  const charged = { ...resume, chargesAgain: true }

  const result = verifyWorkflow(before(executionFlow, 'a2', resume))
  assert.equal(result.status, 'complete')
  assert.equal(result.transitions.length, 2)
  blockedAt(before(executionFlow, 'a2', charged), 'resume-charged', 's1')
})

test('reports only the first impediment and malformed input without judging quality', () => {
  const twoProblems = edit(edit(executionFlow, 'e1', { version: 9 }), 'z1', { sealed: false })
  const missingMission = before(executionFlow, 'o1', { id: 'x1', kind: 'orient' })

  const result = blockedAt(twoProblems, 'version-mismatch', 'e1')
  assert.deepEqual(Object.keys(result).sort(), [
    'executed',
    'facts',
    'impediment',
    'mission',
    'mode',
    'status',
    'transitions',
  ])
  const malformed = blockedAt(missingMission, 'malformed-fact', null)
  assert.equal(malformed.impediment?.index, 3)
  blockedAt(edit(executionFlow, 'a1', { version: -1 }), 'malformed-fact', null)
})

test('review follows a batch submitted in the run before another decision', () => {
  const grouped = edit(edit(without(executionFlow, 'g1'), 'a1', { insideRun: true }), 'a2', {
    insideRun: true,
  })
  const flow = before(grouped, 'z1', fact('g2', 'guidance', { run: 'run-1' }))
  assert.equal(verifyWorkflow(flow).status, 'complete')
  blockedAt(grouped, 'guidance-missing', 'z1')
})

test('a refused action must have a null revision', () => {
  for (const version of [8, 'bogus'])
    blockedAt(
      before(executionFlow, 'a1', { ...action('a0', null), version }),
      'malformed-fact',
      null,
    )
})
test('manual order follows the prepared workflow', () => {
  const swapped = edit(edit(executionFlow, 'm1', { origin: 'qa-investigar' }), 'm2', {
    origin: 'qa-impacto',
  })
  blockedAt(swapped, 'manual-order', 'm1')
})
