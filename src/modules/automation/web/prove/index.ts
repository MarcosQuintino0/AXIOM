import { rmSync } from 'node:fs'
import { join } from 'node:path'

import { checkSuite } from '../check/index.js'
import { suiteHash } from '../files.js'
import { type Plan, readPlan } from '../plan.js'
import { attack } from './batches.js'
import { pilotCases, pilotReasons, rememberCases } from './pilot.js'
import { readRecordings } from './recording.js'
import { type Proof, report } from './report.js'
import { lintSuite, type Round, runTests } from './runner.js'
import { deriveSabotages, type Sabotage, successesOf } from './sabotage.js'
import {
  acceptedBy,
  type CaseProof,
  defectsSeen,
  judgeRounds,
  judgeSabotage,
  judgeUnreachable,
  type Reason,
} from './verdict.js'

export interface ProveOptions {
  rounds: number
  workers: number
  limit: number
  phases: Set<string>
  only: string[] | undefined
}

interface Run {
  suite: string
  folder: string
  plan: Plan
  options: ProveOptions
  ids: string[]
}

interface Measured {
  proofs: CaseProof[]
  unreachable: string[]
  suiteTime: number
  defects: string[]
}

const nothingMeasured = (suiteTime = 0): Measured => ({
  proofs: [],
  unreachable: [],
  suiteTime,
  defects: [],
})

const stopped = (codigo: string, correcao: string, detalhe?: string): Reason => ({
  codigo,
  casos: [],
  correcao,
  ...(detalhe && { detalhe }),
})

async function gate(suite: string, selected: boolean) {
  const nothing: { alerts: string[]; reasons: Reason[] } = { alerts: [], reasons: [] }
  // Skipping the review is only for quick iteration: such a run never counts as delivery.
  if (!selected) return nothing
  const review = checkSuite(suite)
  const alerts = review.achados
    // The proof that is running now replaces the old one.
    .filter(({ nivel, codigo }) => nivel === 'alerta' && codigo !== 'prova-velha')
    .map(({ codigo, onde }) => `${codigo} ${onde}`)
  const reasons = review.achados
    .filter(({ nivel }) => nivel === 'bloqueio')
    .map(({ codigo, onde, mensagem }) => stopped(codigo, mensagem, onde))
  if (reasons.length) return { alerts, reasons }
  const lint = await lintSuite(suite)
  if (!lint.ok)
    reasons.push(
      stopped(
        'conferir-falhou',
        'Corrija tipos e lint (npm run conferir).',
        lint.output.join('\n'),
      ),
    )
  return { alerts, reasons }
}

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

async function sabotage(run: Run, green: string[], slowest: number) {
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
  )
  const untouched = [...queues].filter(([, queue]) => !queue.length).map(([id]) => id)
  const ineffective = proofs.filter((proof) => !measurable(proof)).map(({ id }) => id)
  const unreachable = [...untouched, ...ineffective]
  const reasons = [
    ...unrecorded.map((id) => ({
      ...stopped('teste-sem-mecanismo', 'Importe `test` de src/suporte/teste.ts.'),
      casos: [id],
    })),
    ...judgeSabotage(plan, proofs, control),
    ...judgeUnreachable(plan, unreachable),
  ]
  return { proofs, reasons, unreachable }
}

async function measure(run: Run) {
  const { rounds, suiteTime } = await runRounds(run)
  const broken = executionProblems(run, rounds)
  const defects = defectsSeen(run.plan, rounds[0], run.ids)
  const empty = { ...nothingMeasured(suiteTime), defects }
  if (broken.length) return { ...empty, reasons: broken }
  const judged = judgeRounds(run.plan, rounds, run.ids)
  if (!run.options.phases.has('sabotagem')) return { ...empty, reasons: judged.reasons }
  // Failing tests spend their whole deadline: only healthy ones say how slow the screen is.
  const healthy = [...(rounds[0]?.tests.values() ?? [])].filter((item) => item.passed)
  const slowest = Math.max(0, ...healthy.map((item) => item.duration))
  const attacked = await sabotage(run, judged.green, slowest)
  return { ...attacked, suiteTime, defects, reasons: [...judged.reasons, ...attacked.reasons] }
}

function verdictOf(reasons: Reason[], defects: string[], complete: boolean): Proof['veredito'] {
  if (reasons.length) return 'reprovado'
  if (!complete) return 'parcial'
  return defects.length ? 'pronto-com-defeitos' : 'pronto'
}

function selectedCases(plan: Plan, only: string[] | undefined) {
  const planned = plan.casos.map(({ id }) => id)
  const unknown = only?.filter((id) => !planned.includes(id)) ?? []
  if (unknown.length) throw new Error('Unknown case ID in --casos: ' + unknown.join(', '))
  return only ?? planned
}

const isComplete = ({ only, phases, rounds }: ProveOptions) =>
  !only && phases.size === 3 && rounds >= 3

/** Measure in an empty folder that never outlives the run. */
async function measureCleanly(run: Run) {
  rmSync(run.folder, { recursive: true, force: true })
  try {
    const measured = await measure(run)
    rememberCases(run.suite, run.ids, measured.reasons)
    return measured
  } finally {
    rmSync(run.folder, { recursive: true, force: true })
  }
}

/**
 * A full proof starts with the cases that failed or changed. When one of them is still wrong the
 * rest would be measured in vain; when all pass, everything runs, including them.
 */
async function measureInOrder(run: Run) {
  const pilot = isComplete(run.options) ? pilotCases(run.suite, run.ids) : []
  if (pilot.length) {
    const options = { ...run.options, rounds: 1 }
    const trial = await measureCleanly({ ...run, options, ids: pilot })
    const reasons = pilotReasons(trial.reasons)
    if (reasons.length) return { ...trial, reasons, ids: pilot, pilot: true }
  }
  const measured = await measureCleanly(run)
  const reasons = run.options.only ? pilotReasons(measured.reasons) : measured.reasons
  return { ...measured, reasons, ids: run.ids, pilot: false }
}

const PILOT_ONLY = 'prova-interrompida: rodaram só os casos que mudaram ou falharam'

/** Run the proof in order: static review, stability rounds and network sabotage. */
export async function proveSuite(suite: string, options: ProveOptions) {
  const started = Date.now()
  const hash = suiteHash(suite)
  const { alerts, reasons } = await gate(suite, options.phases.has('check'))
  const executes = options.phases.has('rodadas') || options.phases.has('sabotagem')
  let measured = nothingMeasured()
  let accepted: string[] = []
  let complete = isComplete(options)
  if (!reasons.length && executes) {
    const plan = readPlan(suite)
    const ids = selectedCases(plan, options.only)
    const folder = join(suite, '.prova-tmp')
    const result = await measureInOrder({ suite, folder, plan, options, ids })
    reasons.push(...result.reasons)
    measured = result
    accepted = acceptedBy(plan, result.ids)
    if (result.pilot) {
      complete = false
      alerts.push(`${PILOT_ONLY} (${result.ids.join(', ')})`)
    }
  }
  return report(suite, {
    veredito: verdictOf(reasons, measured.defects, complete),
    entrega: complete,
    hash,
    motivos: reasons,
    casos: measured.proofs,
    semSabotagem: measured.unreachable,
    defeitos: measured.defects,
    aceites: accepted,
    alertas: alerts,
    tempoDaSuiteMs: measured.suiteTime,
    tempoTotalMs: Date.now() - started,
  })
}
