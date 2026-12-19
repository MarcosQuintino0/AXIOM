import { isRecord } from '../../../contracts/record.js'
import { digest } from '../../../core/shared/hash.js'
import type { EffectOutcome, EffectVerdict, Observation, Reading } from './observe.js'
import type { InvestigationMode, InvestigationPlan, StateCheck, StateValue } from './plan.js'

/**
 * One fact handed to the judge. `absence` means the source answered that the subject does not
 * exist; `gap` means the source could not answer and proves nothing.
 */
interface Fact {
  id: string
  kind: 'control' | 'action' | 'observation' | 'absence' | 'gap' | 'cause'
  subject: string | null
  atMs: number | null
  value: StateValue
  type: string | null
}

type HypothesisStatus = 'supported' | 'refuted' | 'open'

/** Structured slice for the judge: relevant facts, verifiable absences and a seal. */
export interface JudgeSlice {
  mode: InvestigationMode
  verdict: EffectVerdict
  reason: string | null
  target: StateCheck
  facts: Fact[]
  absences: string[]
  hypotheses: { id: string; status: HypothesisStatus }[]
  refutation: string[]
  digest: string
}

/**
 * QA report. `cause.status` is `confirmed` only with an excluded alternative. `proof.slice` binds
 * the report to the slice it cites and `proof.digest` seals the whole report body. Both seals are
 * recomputable by anyone: they detect loss or mismatch, not deliberate tampering.
 */
export interface QaReport {
  rule: string
  steps: string[]
  expected: string
  observed: string
  impact: string
  verdict: EffectVerdict
  proof: { slice: string; facts: string[]; digest: string }
  cause: { status: 'confirmed' | 'hypothesis' | 'not-investigated'; statement: string | null }
  nextStep: string
  refutation: string[]
}

/** Losses found in each artifact, kept apart so one is never blamed for the other. */
export interface LossDiagnosis {
  report: string[]
  slice: string[]
}

const DEFECT: ReadonlySet<EffectVerdict> = new Set(['defect', 'absence'])

function typeOf(value: StateValue): string {
  return value === null ? 'null' : typeof value
}

function describe(reading: Reading | null): string {
  if (reading?.status === 'present') {
    return `${JSON.stringify(reading.value)} (${typeOf(reading.value)})`
  }
  return reading?.status === 'absent' ? 'ausente (a fonte respondeu)' : 'sem resposta da fonte'
}

function factKind(observation: Observation): Fact['kind'] {
  const { role, reading } = observation
  if (reading.status === 'unavailable') return 'gap'
  if (reading.status === 'absent') return 'absence'
  if (role === 'control-before' || role === 'control-after') return 'control'
  return role === 'cause' || role === 'alternative' ? 'cause' : 'observation'
}

function isTargetRole(role: Observation['role']): boolean {
  return role === 'target' || role === 'confirm'
}

/**
 * Keep every non-target reading, the target readings where the answer changed and always the last
 * target reading, so the judge sees how long the target was read and not only that it was read.
 */
function relevant(observations: Observation[]): Observation[] {
  const last = observations.findLastIndex(({ role }) => isTargetRole(role))
  let previous: string | undefined
  return observations.filter(({ role, reading }, index) => {
    if (!isTargetRole(role)) return true
    const key = JSON.stringify(reading)
    const changed = key !== previous
    previous = key
    return changed || index === last
  })
}

function collectFacts(outcome: EffectOutcome): Fact[] {
  const facts: Fact[] = relevant(outcome.observations).map((observation) => {
    const { reading } = observation
    const value = reading.status === 'present' ? reading.value : null
    return {
      id: '',
      kind: factKind(observation),
      subject: observation.subject,
      atMs: observation.atMs,
      value,
      type: reading.status === 'present' ? typeOf(value) : null,
    }
  })
  const value = outcome.httpStatus
  if (value !== null) {
    // The action always follows the first control reading.
    facts.splice(1, 0, { id: '', kind: 'action', subject: null, atMs: null, value, type: 'number' })
  }
  return facts.map((fact, index) => ({ ...fact, id: `F${index + 1}` }))
}

function hypothesisStatus(id: string, outcome: EffectOutcome): HypothesisStatus {
  const { verdict, reason, httpStatus } = outcome
  if (verdict === 'expected') return 'refuted'
  if (id === 'missing-source') {
    if (reason === 'source-unavailable') return 'supported'
    return DEFECT.has(verdict) ? 'refuted' : 'open'
  }
  if (!DEFECT.has(verdict)) return 'open'
  if (id === 'claim') return 'supported'
  const success = httpStatus !== null && httpStatus >= 200 && httpStatus < 300
  return id === 'wrong-state' && success ? 'supported' : 'open'
}

function seal(value: unknown): string {
  return digest(JSON.stringify(value))
}

/** Build the judge slice with the relevant facts and verifiable absences of one run. */
export function buildSlice(plan: InvestigationPlan, outcome: EffectOutcome): JudgeSlice {
  const facts = collectFacts(outcome)
  const absences = facts.filter(({ kind }) => kind === 'absence').map(({ id }) => id)
  const body = {
    mode: plan.mode,
    verdict: outcome.verdict,
    reason: outcome.reason,
    target: { ...plan.target },
    facts,
    absences,
    hypotheses: plan.hypotheses.map(({ id }) => ({ id, status: hypothesisStatus(id, outcome) })),
    refutation: [...plan.refutation],
  }
  return { ...body, digest: seal(body) }
}

function observed(plan: InvestigationPlan, outcome: EffectOutcome): string {
  const subject = plan.target.subject
  if (outcome.verdict === 'preparation-error') return `Sem veredito: ${String(outcome.reason)}`
  const http = `HTTP ${String(outcome.httpStatus)}`
  if (outcome.verdict === 'expected') {
    const late = outcome.late ? ' (atualização tardia dentro do prazo)' : ''
    return `${http}; ${subject} atingiu o esperado em ${String(outcome.settledAtMs)} ms${late}`
  }
  const lost = outcome.withdrawn ? '; o valor esperado apareceu e foi retirado' : ''
  const final = describe(outcome.final)
  return `${http}; ${subject} = ${final} após ${String(plan.deadlineMs)} ms${lost}`
}

function nextStep(outcome: EffectOutcome, cause: QaReport['cause']['status']): string {
  if (outcome.verdict === 'preparation-error') {
    return `Corrigir o preparo (${String(outcome.reason)}) e repetir; nada se conclui do produto`
  }
  if (outcome.verdict === 'expected') {
    return outcome.late ? 'Registrar a latência observada' : 'Encerrar a hipótese como refutada'
  }
  if (cause === 'confirmed') return 'Encaminhar o defeito com a causa confirmada'
  return 'Encaminhar o efeito comprovado; confirmar a causa excluindo a alternativa'
}

function causeOf(outcome: EffectOutcome): QaReport['cause'] {
  const { status, statement } = outcome.cause
  if (status === 'confirmed') return { status, statement }
  return { status: statement ? 'hypothesis' : 'not-investigated', statement }
}

/** Build the QA report. It cites the slice facts and claims only the observed effect. */
export function buildReport(
  plan: InvestigationPlan,
  outcome: EffectOutcome,
  slice: JudgeSlice,
): QaReport {
  const { subject, expected } = plan.target
  const cause = causeOf(outcome)
  const facts = slice.facts.map(({ id }) => id)
  const report: QaReport = {
    rule: plan.rule,
    steps: [...plan.steps],
    expected: `${subject} = ${JSON.stringify(expected)} (${typeOf(expected)}) em até ${String(plan.deadlineMs)} ms`,
    observed: observed(plan, outcome),
    impact: plan.impact,
    verdict: outcome.verdict,
    proof: { slice: slice.digest, facts, digest: '' },
    cause,
    nextStep: nextStep(outcome, cause.status),
    refutation: [...plan.refutation],
  }
  report.proof.digest = sealReport(report)
  return report
}

/** Read one key of an artifact that may have lost fields on its way between agents. */
function field(value: unknown, key: string): unknown {
  return isRecord(value) ? value[key] : undefined
}

/**
 * Seal every report field except the seal itself, in a fixed order independent of key order.
 * Missing fields are sealed as `null`, so a damaged report yields a mismatch instead of a throw.
 */
function sealReport(report: unknown): string {
  const proof = field(report, 'proof')
  const cause = field(report, 'cause')
  return seal([
    field(report, 'rule'),
    field(report, 'steps'),
    field(report, 'expected'),
    field(report, 'observed'),
    field(report, 'impact'),
    field(report, 'verdict'),
    field(proof, 'slice'),
    field(proof, 'facts'),
    field(cause, 'status'),
    field(cause, 'statement'),
    field(report, 'nextStep'),
    field(report, 'refutation'),
  ])
}

const REPORT_TEXT = ['rule', 'expected', 'observed', 'impact', 'nextStep'] as const

/** Losses still reported when the report cites another slice and its IDs are not compared. */
const SEAL_LOSS: ReadonlySet<string> = new Set(['report-digest', 'report-missing:proof'])

function stringIds(list: unknown[]): string[] {
  return list.filter((id): id is string => typeof id === 'string')
}

/** IDs of a fact list, or `null` when the list itself was lost. */
function factIds(facts: unknown): string[] | null {
  return Array.isArray(facts) ? stringIds(facts.map((fact: unknown) => field(fact, 'id'))) : null
}

/** IDs in `ids` that `other` lacks; nothing is compared when either list was lost. */
function lacking(ids: string[] | null, other: string[] | null): string[] {
  if (!ids || !other) return []
  const known = new Set(other)
  return ids.filter((id) => !known.has(id))
}

interface SliceState {
  sealed: unknown
  intact: boolean
  ids: string[] | null
}

function inspectSlice(slice: unknown): SliceState {
  if (!isRecord(slice)) {
    return { sealed: null, intact: false, ids: null }
  }
  const { digest: sealed, ...body } = slice
  const intact = typeof sealed === 'string' && seal(body) === sealed
  return { sealed, intact, ids: factIds(field(slice, 'facts')) }
}

/** Seal, proof and text losses of the report, each read only after its type is confirmed. */
function reportShapeLoss(report: unknown): string[] {
  const proof = field(report, 'proof')
  const steps = field(report, 'steps')
  const blank = REPORT_TEXT.filter((key) => {
    const text = field(report, key)
    return typeof text !== 'string' || !text.trim()
  })
  return [
    ...(sealReport(report) === field(proof, 'digest') ? [] : ['report-digest']),
    ...blank.map((key) => `report-field:${key}`),
    ...(Array.isArray(steps) && steps.length > 0 ? [] : ['report-field:steps']),
    ...(Array.isArray(field(proof, 'facts')) ? [] : ['report-missing:proof']),
  ]
}

/**
 * Separate a loss in the report from a loss in the slice by checking each against its seal.
 * `report-slice` means the report cites another slice than the one given, so its fact IDs cannot
 * be compared with this slice. A missing or `null` field is diagnosed, never thrown:
 * `report-field:*`, `report-missing:proof` or `slice-missing:facts`.
 */
export function diagnoseLoss(report: QaReport, slice: JudgeSlice): LossDiagnosis {
  const given = inspectSlice(slice)
  const proof = field(report, 'proof')
  const shape = reportShapeLoss(report)
  if (field(proof, 'slice') !== given.sealed && given.intact) {
    const kept = shape.filter((loss) => SEAL_LOSS.has(loss))
    return { report: [...kept, 'report-slice'], slice: [] }
  }
  const facts = field(proof, 'facts')
  const cited = Array.isArray(facts) ? stringIds(facts) : null
  const sliceLoss = [
    ...(given.intact ? [] : ['slice-digest']),
    ...(given.ids ? [] : ['slice-missing:facts']),
    ...lacking(cited, given.ids).map((id) => `slice-missing:${id}`),
  ]
  const reportLoss = [...shape, ...lacking(given.ids, cited).map((id) => `report-missing:${id}`)]
  return { report: reportLoss, slice: sliceLoss }
}
