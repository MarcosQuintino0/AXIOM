import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'

import { arrayOf, isRecord, requireThat } from '../../src/core/shared/assertions.js'
import { observedResult } from './investigation-bridge.js'
import { agentContext, recordOf } from './investigation-context.js'
import type { InvestigationEngine } from './investigation-engine.js'
import type { ExerciseRecord } from './investigation-exercise.js'
import type { InvestigationWorkspace } from './investigation-workspace.js'

const request = 'Procure bugs e execute os testes'
const reportName = 'speed-report'

/** Synthetic lamp mission, the same for both arms. */
export const lampMission = {
  ticket: 'Lamp stays on after the second toggle',
  manual: 'Toggle inverts the lamp.',
  docs: [
    { id: 'lamp-guide', title: 'Lamp guide', text: 'Each toggle inverts the lamp.' },
    { id: 'bell-guide', title: 'Bell guide', text: 'The bell rings once.' },
  ],
  withKnowledge: true,
}

/** One run and its replay, with the result that the engine observed in each. */
interface RouteAction {
  run: string
  result: ExerciseRecord
  replay: string
  replayed: ExerciseRecord
}

// Written by hand, so an error in the simulator cannot change what the study expects.
const scenarios = [
  { toggles: 1, result: { on: true, toggles: 1 } },
  { toggles: 2, result: { on: false, toggles: 2 } },
  { toggles: 3, result: { on: true, toggles: 3 } },
]

/** What the route must observe: each run, its replay and the same result in both. */
export const expectedActions = scenarios.map(({ result }, index) => ({
  run: 'E' + (index * 2 + 1),
  result,
  replay: 'E' + (index * 2 + 2),
  replayed: result,
}))

/** Commands that the session must record, in order. `product` does not open the session. */
export const expectedCommands = ['orient', ...scenarios.flatMap(() => ['run', 'replay']), 'close']

/** Simulate the lamp without keeping state between calls. */
export function lamp(steps: ExerciseRecord[]): ExerciseRecord {
  requireThat(
    steps.every(({ action }) => action === 'toggle'),
    'Unknown action',
  )
  return { on: steps.length % 2 === 1, toggles: steps.length }
}

function planName(index: number) {
  return 'speed-' + (index + 1)
}

function inputFile(root: string, name: string) {
  return join(root, 'plans', name + '.json')
}

function togglePlan(toggles: number) {
  const body = Array.from({ length: toggles }, () => ({ action: 'toggle' }))
  const actual = { ref: 'lamp', path: ['status'] }
  return {
    steps: [
      { action: 'api', method: 'POST', url: '/exercise', body, saveAs: 'lamp' },
      { action: 'assert', actual, operator: 'equals', expected: 200 },
    ],
  }
}

/** Save every input before the route starts, so both arms read the same files. */
export function saveInputs({ save }: Pick<InvestigationWorkspace, 'save'>) {
  for (const [index, { toggles }] of scenarios.entries()) save(planName(index), togglePlan(toggles))
  save(reportName, {
    summary: 'Roteiro sintético do microbenchmark de latência.',
    findings: [],
    discarded: [],
    limitations: ['Mede somente a latência local dos comandos.'],
  })
}

function sourcesOf(knowledge: unknown) {
  const lookups = arrayOf(knowledge, isRecord) ? knowledge : []
  const found = lookups.flatMap(({ hits }) => (arrayOf(hits, isRecord) ? hits : []))
  return [...new Set(found.map(({ source }) => source))]
}

/** Run the fixed commands of the study and return only what is compared between the arms. */
export async function followRoute({ json, text }: InvestigationEngine, root: string) {
  const { ticket, manual, withKnowledge } = lampMission
  const product = await json('product', request)
  const orientation = await text('orient')
  const context = agentContext({ ticket, manual, withKnowledge, product, orientation })
  const actions: RouteAction[] = []
  for (const index of scenarios.keys()) {
    const original = observedResult(await json('run', inputFile(root, planName(index))))
    const repeated = observedResult(await json('replay', original.id))
    actions.push({
      run: original.id,
      result: original.body,
      replay: repeated.id,
      replayed: repeated.body,
    })
  }
  const closed = recordOf(await json('close', inputFile(root, reportName)))
  return {
    skills: context.skills,
    guidance: context.guidance,
    gaps: context.gaps,
    sources: sourcesOf(context.knowledge),
    actions,
    receipt: recordOf(closed.productReceipt).status,
  }
}

function isText(value: unknown): value is string {
  return typeof value === 'string'
}

/** Refuse a route whose flow, sources, results or receipt differ from the expected ones. */
export function checkRoute(value: unknown) {
  const { skills, sources, actions, receipt } = recordOf(value)
  const granted = new Set(lampMission.docs.map(({ id }) => id))
  requireThat(isDeepStrictEqual(skills, ['qa-investigar']), 'Unexpected investigation flow')
  requireThat(
    arrayOf(sources, isText) &&
      sources.includes('lamp-guide') &&
      sources.every((source) => granted.has(source)),
    'Unexpected knowledge sources',
  )
  requireThat(isDeepStrictEqual(actions, expectedActions), 'Unexpected result or replay')
  requireThat(receipt === 'recorded', 'The mission closed without recording its receipt')
}
