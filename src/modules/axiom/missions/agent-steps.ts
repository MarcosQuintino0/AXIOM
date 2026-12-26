/* Phases of a real investigation in which the executors and the coordinator are asked. */
import { attachImpact } from '../proofs/impact.js'
import { caseId, specOf } from './agent-cases.js'
import type { AgentAnswers } from './agent-model.js'
import { scopeOf, sourcesOf } from './agent-prompts.js'
import { askAgent, askTogether } from './agent-turn.js'
import type { CaseResult, CaseSpec, Role } from './model.js'
import { type Attempt, patchAttempt } from './store-attempts.js'
import { addCases, addPlan, type CaseRow, casesOf, resultsOf, saveCase } from './store-records.js'
import { agentName } from './worker-advice.js'
import { type Job, log, type Ports } from './worker-context.js'
import { specsOf } from './worker-run.js'
import { advance, type Commit } from './worker-steps.js'

/** Whether real agents conduct this attempt. */
export const usesAgents = (attempt: Attempt) => attempt.team.mode === 'agents'

const executorsOf = (attempt: Attempt) =>
  attempt.team.roles.filter((role) => role.kind === 'executor')

/** The coordinator analyses. Without one, the first executor does it. */
function leadOf(attempt: Attempt): Role {
  const lead =
    attempt.team.roles.find((role) => role.kind === 'coordinator') ?? executorsOf(attempt)[0]
  if (!lead) throw new Error('A team needs an executor')
  return lead
}

const analyse = (ports: Ports, job: Job, attempt: Attempt) => {
  const role = leadOf(attempt)
  return askAgent(ports, job, attempt, {
    role,
    task: 'analyze',
    scope: scopeOf(ports, attempt),
    context: { ...sourcesOf(ports, attempt, role), executores: executorsOf(attempt).length },
  })
}

/** Phase `impact`. The score of the engine stays apart from the analysis of the agent. */
export async function analyseStep(ports: Ports, job: Job, attempt: Attempt): Promise<Commit> {
  const impact = ports.catalog.impact(attempt.ticketNumber, attempt.version)
  const sources = await attachImpact(ports, attempt)
  const answer = await analyse(ports, job, attempt)
  return () => {
    if (sources) log(ports, attempt, 'Fontes locais', sources)
    patchAttempt(ports.store, attempt.id, { impact: JSON.stringify(impact) })
    const text = `Análise recebida. Impactos apontados: ${answer.impact.length}.`
    log(ports, attempt, agentName(leadOf(attempt)), text)
    advance(ports, attempt.id, 'impact')
  }
}

function planOf(role: Role, analysis: AgentAnswers['analyze'], ports: Ports, attempt: Attempt) {
  const { focus } = analysis.assignments.find((item) => item.executor === role.number) ?? {}
  return {
    role,
    task: 'plan' as const,
    scope: scopeOf(ports, attempt),
    context: {
      ...sourcesOf(ports, attempt, role),
      analise: analysis.analysis,
      impacto: analysis.impact,
      foco: focus ?? '',
    },
  }
}

/** Phase `plan`. Every executor writes its own cases, at the same time. */
export async function planStep(ports: Ports, job: Job, attempt: Attempt): Promise<Commit> {
  const analysis = await analyse(ports, job, attempt)
  const executors = executorsOf(attempt)
  const answers = await askTogether(
    executors.map((role) => askAgent(ports, job, attempt, planOf(role, analysis, ports, attempt))),
  )
  const cases = answers
    .flatMap((answer, index) => {
      const author = agentName(executors[index] ?? leadOf(attempt))
      return answer.cases.map((item) => ({ item, author }))
    })
    .map(({ item, author }, index) => specOf(item, caseId('CT', index), author))
  return () => {
    const reason = `Casos propostos por ${executors.map(agentName).join(' e ')}.`
    addPlan(ports.store, attempt.id, { version: 1, reason, cases })
    addCases(
      ports.store,
      attempt.id,
      cases.map((spec) => spec.id),
      [],
    )
    log(ports, attempt, 'Motor', `Plano 1: ${reason} Total: ${cases.length}.`)
    advance(ports, attempt.id, 'plan')
  }
}

/** What an agent receives about one executed case. The status is the one of the engine. */
export function observationOf(spec: CaseSpec, status: string, results: CaseResult[]) {
  return {
    caseId: spec.id,
    titulo: spec.title,
    base: spec.rule,
    passos: spec.program?.steps ?? [],
    verificacoes: spec.program?.checks ?? [],
    resultadoDoMotor: status,
    execucoes: results.map(({ round, status: outcome, evidence }) => ({
      rodada: round,
      resultado: outcome,
      esperado: evidence.expected,
      observado: evidence.observed,
      registros: evidence.timeline,
      ...(evidence.inconclusive === undefined ? {} : { semConclusao: evidence.inconclusive }),
    })),
  }
}

function assessmentOf(ports: Ports, attempt: Attempt, role: Role, rows: CaseRow[]) {
  const specs = specsOf(ports, attempt)
  const results = resultsOf(ports.store, attempt.id)
  const observacoes = rows.flatMap((row) => {
    const spec = specs.get(row.caseId)
    const own = results.filter(
      (result) => result.caseId === row.caseId && result.role === 'executor',
    )
    return spec ? [{ ...observationOf(spec, row.status, own), nota: row.note }] : []
  })
  return {
    role,
    task: 'assess' as const,
    scope: scopeOf(
      ports,
      attempt,
      rows.map((row) => row.caseId),
    ),
    context: { ...sourcesOf(ports, attempt, role), observacoes },
  }
}

/** What one executor read in one of its cases. */
interface Assessed {
  row: CaseRow
  reading: AgentAnswers['assess']['readings'][number] | undefined
  who: string
}

/** The agent may lower a result to unknown. It never turns anything into passed or failed. */
function applyReading(ports: Ports, attempt: Attempt, { row, reading, who }: Assessed): void {
  if (!reading || row.status === 'unknown' || reading.verdict === row.status) return
  const note = `${who} não sustentou o resultado do laboratório: ${reading.explanation}`
  saveCase(ports.store, attempt.id, { ...row, status: 'unknown', note })
  log(ports, attempt, who, `${row.caseId} ficou sem conclusão após a leitura das observações.`)
}

/** End of the phase `run`: each executor reads what the laboratory returned for its cases. */
export async function assessStep(ports: Ports, job: Job, attempt: Attempt): Promise<Commit> {
  const specs = specsOf(ports, attempt)
  const rows = casesOf(ports.store, attempt.id)
  const shares = executorsOf(attempt)
    .map((role) => ({
      role,
      who: agentName(role),
      own: rows.filter((row) => specs.get(row.caseId)?.author === agentName(role)),
    }))
    .filter((share) => share.own.length > 0)
  const answers = await askTogether(
    shares.map(({ role, own }) =>
      askAgent(ports, job, attempt, assessmentOf(ports, attempt, role, own)),
    ),
  )
  return () => {
    for (const [index, { own, who }] of shares.entries())
      for (const row of own) {
        const reading = answers[index]?.readings.find((item) => item.caseId === row.caseId)
        applyReading(ports, attempt, { row, reading, who })
      }
    advance(ports, attempt.id, 'run')
  }
}
