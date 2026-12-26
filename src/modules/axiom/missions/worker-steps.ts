import { attachImpact } from '../proofs/impact.js'
import { caseId, reviewCasesOf } from './agent-cases.js'
import { type CaseSpec, type Phase, phases, type Plan } from './model.js'
import { sameTest } from './pending-findings.js'
import { type Attempt, loadAttempt, patchAttempt } from './store-attempts.js'
import { addCases, addPlan, casesOf, plansOf, release, saveQuestion } from './store-records.js'
import { consultAll } from './worker-advice.js'
import { type Job, log, type Ports } from './worker-context.js'

/** The writes of a finished step, applied together with the progress of the attempt. */
export type Commit = () => void

/** Record a phase as done and move to the next one, which depends on the current team. */
export function advance(ports: Ports, id: string, phase: Phase): void {
  const attempt = loadAttempt(ports.store, id)
  const reviewed = attempt.team.roles.some((role) => role.kind === 'reviewer')
  let next = phases[phases.indexOf(phase) + 1] ?? 'verdict'
  if (next === 'review' && !reviewed) next = 'verdict'
  if (next === 'verdict') release(ports.store, id)
  const done = [...attempt.done.filter((entry) => entry !== phase), phase]
  patchAttempt(ports.store, id, { phase: next, done })
}

function readTicket(ports: Ports, attempt: Attempt): Commit {
  const ticket = ports.catalog.tickets.find((entry) => entry.number === attempt.ticketNumber)
  const criteria = ticket?.criteria.length ?? 0
  return () => {
    const text = `Chamado #${attempt.ticketNumber} lido. Critérios de aceite: ${criteria}.`
    log(ports, attempt, 'Zoho simulado', text)
    advance(ports, attempt.id, 'ticket')
  }
}

function readSources(ports: Ports, attempt: Attempt): Commit {
  const { commits } = ports.catalog.manifest(attempt.version)
  const rules = ports.catalog.rules(attempt.ticketNumber)
  const divergent = rules.filter((rule) => rule.state === 'divergent').length
  return () => {
    const changes = commits.map((commit) => `${commit.sha} ${commit.summary}`).join('; ')
    log(ports, attempt, 'Git', `Versão ${attempt.version}: ${changes || 'sem commits'}.`)
    const summary = `Regras lidas: ${rules.length}. Divergentes: ${divergent}.`
    log(ports, attempt, 'Knowledge Core', summary)
    // Real agents never receive a divergent rule as an expected result, so nothing waits for it.
    const asks = attempt.team.mode !== 'agents' && ports.catalog.question(attempt.ticketNumber)
    if (asks) saveQuestion(ports.store, attempt.id, 'open')
    advance(ports, attempt.id, 'sources')
  }
}

async function analyseImpact(ports: Ports, job: Job, attempt: Attempt): Promise<Commit> {
  const impact = ports.catalog.impact(attempt.ticketNumber, attempt.version)
  const sources = await attachImpact(ports, attempt)
  await consultAll(ports, job, attempt, 'coordinator')
  return () => {
    if (sources) log(ports, attempt, 'Fontes locais', sources)
    patchAttempt(ports.store, attempt.id, { impact: JSON.stringify(impact) })
    log(ports, attempt, 'Motor', `Impacto calculado: nota ${impact.score} de 10.`)
    advance(ports, attempt.id, 'impact')
  }
}

/**
 * Failures that only the reviewer proved, as cases of the plan. They take the next free numbers,
 * which also skip the cases that will not be retested. An exact copy of a planned case is not
 * added: `repeated` has the number of that case.
 */
function carriedFindings(ports: Ports, origin: string, specs: CaseSpec[], planned: CaseSpec[]) {
  const first = Math.max(0, ...specs.map((spec) => Number(/^CT-(\d+)$/.exec(spec.id)?.[1] ?? 0)))
  const added: CaseSpec[] = []
  const repeated: string[] = []
  const links: string[] = []
  for (const { spec, status } of reviewCasesOf(ports.store, origin)) {
    if (status !== 'failed') continue
    const same = [...planned, ...added].find((entry) => sameTest(entry, spec))
    const id = same?.id ?? caseId('CT', first + added.length)
    if (same) repeated.push(id)
    else added.push({ ...spec, id })
    links.push(`${id} repete ${spec.id} da investigação original.`)
  }
  return { added, repeated, links }
}

/**
 * A retest runs what failed first, including what only the reviewer found, then what passed. The
 * rest stays in the limits.
 */
function retestPlan(ports: Ports, attempt: Attempt): { plans: Plan[]; targets: string[] } {
  const origin = casesOf(ports.store, attempt.origin)
  const specs = plansOf(ports.store, attempt.origin).at(-1)?.cases ?? []
  const withStatus = (status: string) =>
    origin
      .filter((row) => row.status === status)
      .flatMap((row) => specs.filter((spec) => spec.id === row.caseId))
  const planned = [...withStatus('failed'), ...withStatus('passed')]
  const { added, repeated, links } = carriedFindings(ports, attempt.origin, specs, planned)
  const failed = new Set([...withStatus('failed').map((spec) => spec.id), ...repeated])
  const first = [...planned.filter((spec) => failed.has(spec.id)), ...added]
  const cases = [...first, ...planned.filter((spec) => !failed.has(spec.id))]
  const reason = ['Reteste: primeiro o que falhou, depois o que passou.', ...links].join(' ')
  return { plans: [{ version: 1, reason, cases }], targets: first.map((spec) => spec.id) }
}

async function writePlan(ports: Ports, job: Job, attempt: Attempt): Promise<Commit> {
  const { plans, targets } =
    attempt.kind === 'retest'
      ? retestPlan(ports, attempt)
      : { plans: ports.catalog.plans(attempt.ticketNumber).slice(0, 2), targets: [] }
  await consultAll(ports, job, attempt, 'executor')
  return () => {
    for (const plan of plans) {
      addPlan(ports.store, attempt.id, plan)
      log(ports, attempt, 'Motor', `Plano ${plan.version}: ${plan.reason}`)
    }
    const cases = plans.at(-1)?.cases ?? []
    addCases(
      ports.store,
      attempt.id,
      cases.map((spec) => spec.id),
      targets,
    )
    const question = ports.catalog.question(attempt.ticketNumber)
    if (question && !cases.some((spec) => spec.question === question.id))
      ports.store.run('DELETE FROM questions WHERE attempt=?', attempt.id)
    advance(ports, attempt.id, 'plan')
  }
}

/** The phases that only read, which may run while another attempt holds the base. */
export async function readingStep(ports: Ports, job: Job, attempt: Attempt): Promise<Commit> {
  if (attempt.phase === 'ticket') return readTicket(ports, attempt)
  if (attempt.phase === 'sources') return readSources(ports, attempt)
  if (attempt.phase === 'impact') return analyseImpact(ports, job, attempt)
  return writePlan(ports, job, attempt)
}
