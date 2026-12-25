import { join } from 'node:path'

import { checkSuite } from '../check/index.js'
import { suiteHash } from '../files.js'
import { type Plan, readPlan } from '../plan.js'
import { writeRules } from '../rules.js'
import {
  measureCleanly,
  type Measured,
  type ProveOptions,
  type Run,
  stopped,
  unreachableIn,
} from './measure.js'
import { caseHashes, type Evidence, forget, recall, remember } from './memory.js'
import { type Proof, report } from './report.js'
import { lintSuite } from './runner.js'
import {
  acceptedBy,
  accusedIn,
  type CaseProof,
  judgeSuite,
  judgeTests,
  type Reason,
} from './verdict.js'

export type { ProveOptions } from './measure.js'

/** While the suite is being written, cases without a test only matter if they were chosen. */
const UNFINISHED = new Set(['caso-sem-teste', 'acao-sem-caso'])

function matters({ codigo, onde }: { codigo: string; onde: string }, only: string[] | undefined) {
  if (!only || !UNFINISHED.has(codigo)) return true
  return onde.split(', ').some((id) => only.includes(id))
}

async function gate(suite: string, selected: boolean, only: string[] | undefined) {
  const nothing: { alerts: string[]; reasons: Reason[] } = { alerts: [], reasons: [] }
  // Skipping the review is only for quick iteration: such a run never counts as delivery.
  if (!selected) return nothing
  const review = checkSuite(suite)
  const alerts = review.achados
    // The proof that is running now replaces the old one.
    .filter(({ nivel, codigo }) => nivel === 'alerta' && codigo !== 'prova-velha')
    .map(({ codigo, onde }) => `${codigo} ${onde}`)
  const reasons = review.achados
    .filter((item) => item.nivel === 'bloqueio' && matters(item, only))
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

const proofsOf = (evidence: Map<string, Evidence>) =>
  [...evidence.values()].flatMap(({ proof }) => proof ?? [])

/** Measure some cases now and keep what they showed. */
async function measureNow(run: Run, hashes: Map<string, string>, known: CaseProof[]) {
  const measured = await measureCleanly(run, known)
  const { phases, rounds } = run.options
  // Fewer rounds or no sabotage serve to iterate, never as evidence for a delivery.
  if (phases.has('rodadas') && phases.has('sabotagem') && rounds >= 3)
    remember(run.suite, hashes, { ...measured, ids: run.ids, limit: run.options.limit })
  return measured
}

/** Critical cases that trusted another test to accuse a point that nobody accuses anymore. */
function orphans(proofs: CaseProof[]) {
  const accused = accusedIn(proofs)
  return proofs.filter(({ relies }) => relies.some((key) => !accused.has(key))).map(({ id }) => id)
}

interface Outcome {
  measured: Measured
  /** Every valid proof, new or kept. */
  proofs: CaseProof[]
  unreachable: string[]
  ran: string[]
  /** The whole suite was judged. */
  whole: boolean
}

/** Cases without valid evidence go first. While one of them is wrong, the rest would run in vain. */
async function provePending(run: Run, hashes: Map<string, string>, fresh: boolean) {
  const kept = fresh ? new Map<string, Evidence>() : recall(run.suite, hashes, run.options.limit)
  let ids = run.ids.filter((id) => !kept.has(id))
  let measured: Measured | undefined
  let proofs = proofsOf(kept)
  const ran = new Set<string>()
  // Only a single batch with every case also shows that the tests pass together.
  const together = ids.length === run.ids.length
  let batches = 0
  while (ids.length) {
    measured = await measureNow({ ...run, ids }, hashes, proofs)
    batches++
    for (const id of ids) ran.add(id)
    proofs = [...proofs.filter(({ id }) => !ran.has(id)), ...measured.proofs]
    if (measured.reasons.length) break
    ids = orphans(proofs).filter((id) => !ran.has(id))
  }
  // The report follows the plan, whatever was measured now or before.
  proofs.sort((left, right) => run.ids.indexOf(left.id) - run.ids.indexOf(right.id))
  return { measured, proofs, ran: [...ran], together: together && batches === 1 }
}

/** One round of the whole suite. A case that fails here loses the proof it had kept. */
async function runTogether(run: Run) {
  const options = { ...run.options, rounds: 1, phases: new Set(['rodadas']) }
  const measured = await measureCleanly({ ...run, options }, [])
  forget(
    run.suite,
    measured.reasons.flatMap(({ casos }) => casos),
  )
  return measured
}

/**
 * A delivery proves what changed and then runs the whole suite once, because the tests must also
 * pass together. Evidence of an unchanged test is kept.
 */
async function proveDelivery(
  run: Run,
  hashes: Map<string, string>,
  fresh: boolean,
): Promise<Outcome> {
  const { measured, proofs, ran, together: one } = await provePending(run, hashes, fresh)
  if (measured?.reasons.length && !one)
    return { measured, proofs: measured.proofs, unreachable: [], ran, whole: false }
  const together = measured && one ? measured : await runTogether(run)
  const unreachable = unreachableIn(together.green, proofs)
  // Gaps of the suite only matter once every test is right by itself.
  const reasons = together.reasons.length
    ? together.reasons
    : // The plan may have changed since a proof was kept: judge every one again.
      [...judgeTests(run.plan, proofs), ...judgeSuite(run.plan, proofs, unreachable)]
  return { measured: { ...together, reasons }, proofs, unreachable, ran, whole: true }
}

/** A chosen part of the suite, to iterate. Points that depend on the other tests are left out. */
async function provePart(run: Run, hashes: Map<string, string>): Promise<Outcome> {
  const kept = proofsOf(recall(run.suite, hashes, run.options.limit)).filter(
    ({ id }) => !run.ids.includes(id),
  )
  const measured = await measureNow(run, hashes, kept)
  const sabotaged = run.options.phases.has('sabotagem')
  return {
    measured,
    proofs: measured.proofs,
    unreachable: sabotaged ? unreachableIn(measured.green, measured.proofs) : [],
    ran: run.ids,
    whole: false,
  }
}

const PENDING_ONLY = 'prova-interrompida: rodaram só os casos novos, alterados ou que falharam'

function summary(outcome: Outcome | undefined, plan: Plan | undefined) {
  if (!outcome || !plan)
    return {
      casos: [],
      medidos: [],
      semSabotagem: [],
      defeitos: [],
      aceites: [],
      tempoDaSuiteMs: 0,
    }
  const { measured, proofs, unreachable, ran, whole } = outcome
  return {
    casos: proofs,
    medidos: ran,
    semSabotagem: unreachable,
    defeitos: measured.defects,
    aceites: acceptedBy(plan, whole ? plan.casos.map(({ id }) => id) : ran),
    tempoDaSuiteMs: measured.suiteTime,
  }
}

/** Run the proof in order: static review, stability rounds and network sabotage. */
export async function proveSuite(suite: string, options: ProveOptions) {
  const started = Date.now()
  const hash = suiteHash(suite)
  const { alerts, reasons } = await gate(suite, options.phases.has('check'), options.only)
  const executes = options.phases.has('rodadas') || options.phases.has('sabotagem')
  const complete = isComplete(options)
  let outcome: Outcome | undefined
  let plan: Plan | undefined
  if (!reasons.length && executes) {
    plan = readPlan(suite)
    const ids = selectedCases(plan, options.only)
    const run = { suite, folder: join(suite, '.prova-tmp'), plan, options, ids }
    const hashes = caseHashes(suite, plan)
    outcome = complete
      ? await proveDelivery(run, hashes, options.fresh === true)
      : await provePart(run, hashes)
    reasons.push(...outcome.measured.reasons)
    if (complete && !outcome.whole) alerts.push(`${PENDING_ONLY} (${outcome.ran.join(', ')})`)
    if (outcome.whole) writeRules(suite, plan, outcome.measured.tests)
  }
  const delivery = complete && outcome?.whole !== false
  return report(suite, {
    veredito: verdictOf(reasons, outcome?.measured.defects ?? [], delivery),
    entrega: delivery,
    hash,
    motivos: reasons,
    ...summary(outcome, plan),
    alertas: alerts,
    tempoTotalMs: Date.now() - started,
  })
}
