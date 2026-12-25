import { rmSync } from 'node:fs'
import { join } from 'node:path'

import type { Plan } from '../plan.js'
import { attack } from './batches.js'
import { readRecordings } from './recording.js'
import { type Round, runTests, type TestResult } from './runner.js'
import { deriveSabotages, type Sabotage, successesOf } from './sabotage.js'
import {
  accusedIn,
  type CaseProof,
  defectsSeen,
  judgeControl,
  judgeRounds,
  judgeTests,
  type Reason,
} from './verdict.js'

export interface ProveOptions {
  rounds: number
  workers: number
  limit: number
  phases: Set<string>
  only: string[] | undefined
  /** Ignore the evidence kept from earlier proofs. */
  fresh?: boolean
}

export interface Run {
  suite: string
  folder: string
  plan: Plan
  options: ProveOptions
  ids: string[]
}

export interface Measured {
  proofs: CaseProof[]
  /** Passing cases without a declared defect. */
  green: string[]
  tests: Map<string, TestResult>
  suiteTime: number
  defects: string[]
  reasons: Reason[]
}

/** A reason about the run as a whole, without a case to blame. */
export const stopped = (codigo: string, correcao: string, detalhe?: string): Reason => ({
  codigo,
  casos: [],
  correcao,
  ...(detalhe && { detalhe }),
})

async function runRounds(run: Run) {
  const rounds: Round[] = []
  const total = run.options.phases.has('rodadas') ? run.options.rounds : 1
  const started = Date.now()
  let suiteTime = 0
  for (let index = 0; index < total; index++) {
    const round = await runTests({
      suite: run.suite,
      folder: join(run.folder, 'rodada-' + index),
      workers: run.options.workers,
      ids: run.ids,
      ...(index === 0
        ? { env: { QA_PROVA_GRAVAR: join(run.folder, 'gravacao') } }
        : { seed: index * 7919 }),
    })
    if (!index) suiteTime = Date.now() - started
    rounds.push(round)
  }
  return { rounds, suiteTime }
}

function executionProblems(run: Run, rounds: Round[]) {
  const problem = rounds.flatMap((round) => round.problems)[0]
  const missing = run.ids.filter((id) => !rounds[0]?.tests.has(id))
  if (!problem && !missing.length && run.ids.length) return []
  return [
    stopped(
      'execucao-falhou',
      'A suíte não rodou por inteiro. Confira o ambiente e rode npm run testar.',
      problem ?? 'sem resultado: ' + missing.join(', '),
    ),
  ]
}

/** Every sabotage that the recording of each green test supports, most telling first. */
function queuesFor(run: Run, green: string[]) {
  const recordings = readRecordings(join(run.folder, 'gravacao'))
  const successes = successesOf(recordings.values())
  const queues = new Map<string, Sabotage[]>()
  for (const id of green) {
    const recording = recordings.get(id)
    if (recording) queues.set(id, deriveSabotages(recording, successes))
  }
  return { queues, unrecorded: green.filter((id) => !recordings.has(id)) }
}

const measurable = ({ attacks }: CaseProof) =>
  attacks.some(({ outcome }) => outcome.verdict !== 'sem-efeito')

/** One proof without effect says as much as none: the case was not reached. */
export const unreachableIn = (ids: string[], proofs: CaseProof[]) => {
  const reached = new Set(proofs.filter(measurable).map(({ id }) => id))
  return ids.filter((id) => !reached.has(id))
}

async function sabotage(run: Run, green: string[], slowest: number, known: CaseProof[]) {
  const { suite, folder, plan, options } = run
  const { queues, unrecorded } = queuesFor(run, green)
  const critical = new Set(
    plan.casos.filter(({ risco }) => risco === 'critico').map(({ id }) => id),
  )
  // Twice the slowest healthy test, within bounds, so that a slow screen is not read as detection.
  const timeout = Math.min(Math.max(2 * slowest, 3_000), 10_000)
  const { workers, limit } = options
  const { proofs, control } = await attack(
    { suite, folder, workers, limit, timeout },
    queues,
    critical,
    accusedIn(known),
  )
  const reasons = [
    ...unrecorded.map((id) => ({
      ...stopped('teste-sem-mecanismo', 'Importe `test` de suporte/teste.ts.'),
      casos: [id],
    })),
    ...judgeControl(control),
    ...judgeTests(plan, proofs),
  ]
  return { proofs, reasons }
}

async function measureRounds(run: Run) {
  const { rounds, suiteTime } = await runRounds(run)
  const broken = executionProblems(run, rounds)
  const tests = rounds[0]?.tests ?? new Map<string, TestResult>()
  const defects = defectsSeen(run.plan, rounds[0], run.ids)
  const judged = judgeRounds(run.plan, rounds, run.ids)
  return {
    tests,
    suiteTime,
    defects,
    broken: broken.length > 0,
    green: judged.green,
    reasons: broken.length ? broken : judged.reasons,
  }
}

/** Rounds and sabotage of the chosen cases. `known` holds the valid proofs of the others. */
async function measure(run: Run, known: CaseProof[]): Promise<Measured> {
  const first = await measureRounds(run)
  if (first.broken || !run.options.phases.has('sabotagem')) return { ...first, proofs: [] }
  // Failing tests spend their whole deadline: only healthy ones say how slow the screen is.
  const healthy = [...first.tests.values()].filter((item) => item.passed)
  const slowest = Math.max(0, ...healthy.map((item) => item.duration))
  const attacked = await sabotage(run, first.green, slowest, known)
  return { ...first, proofs: attacked.proofs, reasons: [...first.reasons, ...attacked.reasons] }
}

/** Measure in an empty folder that never outlives the run. */
export async function measureCleanly(run: Run, known: CaseProof[]) {
  rmSync(run.folder, { recursive: true, force: true })
  try {
    return await measure(run, known)
  } finally {
    rmSync(run.folder, { recursive: true, force: true })
  }
}
