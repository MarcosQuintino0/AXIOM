import { rmSync } from 'node:fs'
import { join } from 'node:path'

import { checkSuite } from '../check/index.js'
import { suiteHash } from '../files.js'
import { type Plan, readPlan } from '../plan.js'
import { attack } from './batches.js'
import { readRecordings } from './recording.js'
import { type Proof, report } from './report.js'
import { lintSuite, type Round, runTests } from './runner.js'
import { deriveSabotages, type Sabotage, successesOf } from './sabotage.js'
import { type CaseProof, judgeRounds, judgeSabotage, type Reason } from './verdict.js'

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
}

const nothingMeasured = (suiteTime = 0): Measured => ({ proofs: [], unreachable: [], suiteTime })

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
    .filter(({ nivel }) => nivel === 'alerta')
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

/** Keep the most telling sabotages within the limit; essential ones left out are reported. */
function queuesFor(run: Run, green: string[]) {
  const recordings = readRecordings(join(run.folder, 'gravacao'))
  const successes = successesOf(recordings.values())
  const queues = new Map<string, Sabotage[]>()
  const omitted = new Map<string, string[]>()
  for (const id of green) {
    const recording = recordings.get(id)
    if (!recording) continue
    const all = deriveSabotages(recording, successes)
    queues.set(id, all.slice(0, run.options.limit))
    const rest = all.slice(run.options.limit).filter((item) => item.essential)
    omitted.set(
      id,
      rest.map(({ name }) => name),
    )
  }
  const unrecorded = green.filter((id) => !recordings.has(id))
  return { queues, omitted, unrecorded }
}

async function sabotage(run: Run, green: string[], slowest: number) {
  const { queues, omitted, unrecorded } = queuesFor(run, green)
  // Twice the slowest healthy test, within bounds, so that a slow screen is not read as detection.
  const timeout = Math.min(Math.max(2 * slowest, 3_000), 10_000)
  const { results, control } = await attack(
    { suite: run.suite, folder: run.folder, workers: run.options.workers, timeout },
    queues,
  )
  const proofs: CaseProof[] = [...results].map(([id, attacks]) => ({
    id,
    attacks,
    omitted: omitted.get(id) ?? [],
  }))
  const reasons = [
    ...unrecorded.map((id) => ({
      ...stopped('teste-sem-mecanismo', 'Importe `test` de src/suporte/teste.ts.'),
      casos: [id],
    })),
    ...judgeSabotage(run.plan, proofs, control),
  ]
  const unreachable = [...queues].filter(([, queue]) => !queue.length).map(([id]) => id)
  return { proofs, reasons, unreachable }
}

async function measure(run: Run) {
  const { rounds, suiteTime } = await runRounds(run)
  const broken = executionProblems(run, rounds)
  const empty = nothingMeasured(suiteTime)
  if (broken.length) return { ...empty, reasons: broken }
  const judged = judgeRounds(run.plan, rounds, run.ids)
  if (!run.options.phases.has('sabotagem')) return { ...empty, reasons: judged.reasons }
  // Failing tests spend their whole deadline: only healthy ones say how slow the screen is.
  const healthy = [...(rounds[0]?.tests.values() ?? [])].filter((item) => item.passed)
  const slowest = Math.max(0, ...healthy.map((item) => item.duration))
  const attacked = await sabotage(run, judged.green, slowest)
  return { ...attacked, suiteTime, reasons: [...judged.reasons, ...attacked.reasons] }
}

function verdictOf(reasons: Reason[], defects: string[]): Proof['veredito'] {
  if (reasons.length) return 'reprovado'
  return defects.length ? 'pronto-com-defeitos' : 'pronto'
}

function selectedCases(plan: Plan, only: string[] | undefined) {
  const planned = plan.casos.map(({ id }) => id)
  const unknown = only?.filter((id) => !planned.includes(id)) ?? []
  if (unknown.length) throw new Error('Unknown case ID in --casos: ' + unknown.join(', '))
  return only ?? planned
}

/** Run the proof in order: static review, stability rounds and network sabotage. */
export async function proveSuite(suite: string, options: ProveOptions) {
  const started = Date.now()
  const hash = suiteHash(suite)
  const { alerts, reasons } = await gate(suite, options.phases.has('check'))
  const executes = options.phases.has('rodadas') || options.phases.has('sabotagem')
  const folder = join(suite, '.prova-tmp')
  let measured = nothingMeasured()
  let defects: string[] = []
  if (!reasons.length && executes) {
    const plan = readPlan(suite)
    const ids = selectedCases(plan, options.only)
    rmSync(folder, { recursive: true, force: true })
    try {
      const result = await measure({ suite, folder, plan, options, ids })
      reasons.push(...result.reasons)
      measured = result
    } finally {
      rmSync(folder, { recursive: true, force: true })
    }
    defects = plan.defeitos
      .filter((item) => item.casos.some((id) => ids.includes(id)))
      .map(({ id, casos }) => `${id}: ${casos.join(', ')}`)
  }
  const complete = !options.only && options.phases.size === 3 && options.rounds >= 3
  return report(suite, {
    veredito: verdictOf(reasons, defects),
    entrega: complete,
    hash,
    motivos: reasons,
    casos: measured.proofs,
    semSabotagem: measured.unreachable,
    defeitos: defects,
    alertas: alerts,
    tempoDaSuiteMs: measured.suiteTime,
    tempoTotalMs: Date.now() - started,
  })
}
