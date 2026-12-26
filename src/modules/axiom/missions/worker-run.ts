import { programScenario } from './agent-program.js'
import type { CaseSpec, Evidence, Outcome, Scenario } from './model.js'
import { Interruption } from './store.js'
import type { Attempt } from './store-attempts.js'
import {
  addResult,
  type CaseRow,
  casesOf,
  plansOf,
  questionState,
  resultsOf,
  saveCase,
  saveQuestion,
} from './store-records.js'
import { caseTools, EnvironmentChanged } from './tools.js'
import { type Job, log, now, type Ports } from './worker-context.js'
import { advance, type Commit } from './worker-steps.js'

/** What one execution produced: evidence, or the reason why nothing may be concluded. */
export type Execution =
  /** `unproved` means that the recording could not be kept. The result is still valid. */
  { evidence: Evidence; unproved?: boolean } | { note: string }

const words: Readonly<Record<Outcome, string>> = {
  passed: 'passou',
  failed: 'falhou',
  unknown: 'sem conclusão',
}

/** Result of one piece of evidence. An inconclusive one never passes. */
const statusOfEvidence = (evidence: Evidence): Outcome => {
  if (evidence.inconclusive !== undefined) return 'unknown'
  return evidence.matches ? 'passed' : 'failed'
}

/** Specifications of the newest plan, by case ID. */
export const specsOf = (ports: Ports, attempt: Attempt): Map<string, CaseSpec> =>
  new Map((plansOf(ports.store, attempt.id).at(-1)?.cases ?? []).map((spec) => [spec.id, spec]))

/** The scenario of a case: the program written by an agent, or the one of the catalog. */
function scenarioOf(
  ports: Ports,
  attempt: Attempt,
  caseId: string,
  own?: CaseSpec,
): Scenario | undefined {
  const spec = own ?? specsOf(ports, attempt).get(caseId)
  if (spec?.program) return programScenario(spec, spec.program)
  return ports.catalog.scenario(attempt.ticketNumber, caseId)
}

interface Run {
  row: Pick<CaseRow, 'caseId' | 'salt'>
  role: 'executor' | 'reviewer'
  round: number
  /** Such as `Executor 1`. */
  agent: string
  /** Case that is not in the plan, such as one of the reviewer. */
  spec?: CaseSpec
}

/** Start the recording of one execution, when the capability is on. */
function record(ports: Ports, job: Job, attempt: Attempt, run: Run & { spec: CaseSpec }) {
  const { row, role, round, agent, spec } = run
  const repeatsFailure = resultsOf(ports.store, attempt.id).some(
    (result) => result.caseId === row.caseId && result.status === 'failed',
  )
  const { signal } = job
  return ports.proofs?.begin({ attempt, spec, role, round, agent, repeatsFailure, signal })
}

/** Why an execution stopped before its comparison. */
const interruptionOf = (error: Interruption) =>
  error instanceof EnvironmentChanged
    ? 'A versão instalada mudou durante a execução. O teste parou sem conclusão.'
    : 'A execução foi interrompida antes da conferência.'

/** Run one case on new data. A laboratory error is a note, never a success. */
export async function execute(
  ports: Ports,
  job: Job,
  attempt: Attempt,
  run: Run,
): Promise<Execution> {
  const { row, role, round, spec } = run
  const scenario = scenarioOf(ports, attempt, row.caseId, spec)
  if (!scenario) return { note: 'Não há cenário executável para este caso.' }
  job.onCase(row.caseId)
  const recording = await record(ports, job, attempt, { ...run, spec: scenario.spec })
  const tools = caseTools(ports, {
    attempt,
    session: attempt.session,
    caseId: row.caseId,
    role,
    round: row.salt === 0 ? String(round) : `${round}.${row.salt}`,
    loseAt: scenario.loseAnswerAt,
    recording,
  })
  try {
    const evidence = await scenario.run(tools)
    const kept = await recording?.complete(evidence, statusOfEvidence(evidence))
    return { evidence, ...(kept === false && { unproved: true }) }
  } catch (error) {
    if (error instanceof Interruption) {
      await recording?.interrupt(interruptionOf(error))
      throw error
    }
    await recording?.interrupt('O laboratório não respondeu. Nada foi concluído.')
    return { note: 'O laboratório não respondeu. Nada foi concluído.' }
  } finally {
    job.onCase('')
  }
}

/** Keep the evidence of one execution and tell what it showed. */
export function recordResult(
  ports: Ports,
  attempt: Attempt,
  execution: Execution,
  about: { caseId: string; role: 'executor' | 'reviewer'; agent: string; round: number },
): Outcome {
  if ('note' in execution) {
    log(ports, attempt, `Laboratório ${attempt.base}`, `${about.caseId}: ${execution.note}`)
    return 'unknown'
  }
  const status = statusOfEvidence(execution.evidence)
  const { evidence } = execution
  addResult(ports.store, attempt.id, { ...about, status, evidence, time: now(ports) })
  const text = `${about.caseId} executado por ${about.agent}: ${words[status]}.`
  log(ports, attempt, `Laboratório ${attempt.base}`, text)
  if (execution.unproved)
    log(ports, attempt, 'Motor', `${about.caseId}: a gravação desta execução não foi guardada.`)
  return status
}

/** State of a case after the executions of the executor, oldest first. */
function conclude(
  row: CaseRow,
  statuses: Outcome[],
  execution: Execution,
): Pick<CaseRow, 'status' | 'note'> {
  if ('note' in execution) return { status: 'unknown', note: execution.note }
  const last = statuses.at(-1)
  if (last === 'unknown')
    return { status: 'unknown', note: execution.evidence.inconclusive ?? 'Sem conclusão.' }
  if (statuses.length === 1) {
    if (last === 'failed') return { status: 'analysis', note: '' }
    return { status: row.target ? '' : 'passed', note: '' }
  }
  if (statuses.every((status) => status === last)) return { status: last ?? 'unknown', note: '' }
  return { status: 'unknown', note: 'Não se repetiu.' }
}

function skip(ports: Ports, attempt: Attempt, row: CaseRow, state: 'open' | 'kept' | 'expired') {
  const note =
    state === 'kept'
      ? 'A divergência entre as fontes foi mantida, sem resultado esperado.'
      : 'A pergunta sobre a regra não foi respondida a tempo.'
  return () => {
    // An answer given while this step was starting is honoured in the next one.
    if (questionState(ports.store, attempt.id)?.state !== state) return
    if (state === 'open') saveQuestion(ports.store, attempt.id, 'expired')
    saveCase(ports.store, attempt.id, { ...row, status: 'unknown', note })
    log(ports, attempt, 'Motor', `${row.caseId} sem conclusão. ${note}`)
  }
}

async function runExecutor(
  ports: Ports,
  job: Job,
  attempt: Attempt,
  row: CaseRow,
): Promise<Commit> {
  const earlier = resultsOf(ports.store, attempt.id).filter(
    (result) => result.caseId === row.caseId && result.role === 'executor',
  )
  const round = earlier.length + 1
  const executors = attempt.team.roles.filter((role) => role.kind === 'executor').length
  const author = specsOf(ports, attempt).get(row.caseId)?.author
  const agent = author ?? `Executor ${(row.position % Math.max(executors, 1)) + 1}`
  const execution = await execute(ports, job, attempt, { row, role: 'executor', round, agent })
  return () => {
    const about = { caseId: row.caseId, role: 'executor' as const, agent, round }
    const status = recordResult(ports, attempt, execution, about)
    const statuses = [...earlier.map((result) => result.status), status]
    saveCase(ports.store, attempt.id, { ...row, ...conclude(row, statuses, execution) })
  }
}

/**
 * One step of the phase `run`: one execution of the next case that may run. `close` ends the
 * phase when nothing is pending.
 */
export async function runStep(
  ports: Ports,
  job: Job,
  attempt: Attempt,
  close: () => Commit | Promise<Commit> = () => () => advance(ports, attempt.id, 'run'),
): Promise<Commit> {
  const pending = casesOf(ports.store, attempt.id).filter(
    (row) => row.status === '' || row.status === 'analysis',
  )
  const specs = specsOf(ports, attempt)
  const question = ports.catalog.question(attempt.ticketNumber)
  const state = questionState(ports.store, attempt.id)?.state
  const depends = (row: CaseRow) =>
    question !== undefined && specs.get(row.caseId)?.question === question.id
  const next = pending.find((row) => !(state === 'open' && depends(row))) ?? pending[0]
  if (!next) return close()
  if (depends(next) && (state === 'open' || state === 'kept' || state === 'expired'))
    return skip(ports, attempt, next, state)
  return runExecutor(ports, job, attempt, next)
}
