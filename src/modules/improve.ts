import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { safeLabel } from '../context/safety.js'
import { read, save } from '../core/persistence/json.js'
import { isRecord, requireThat as check } from '../core/shared/assertions.js'
import { now } from '../core/shared/clock.js'
import { digest } from '../core/shared/hash.js'
import type { RunContext } from '../core/types.js'
import { sealed } from './review.js'

const remedies = {
  context: 'Vincular a hipótese a uma regra verificável, registrando contradições e versão.',
  missing: 'Gerar uma relação independente entre operações e variar uma condição por vez.',
  priority: 'Reservar uma execução para cada domínio crítico antes de repetir fluxos.',
  assertion: 'Validar a origem da observação e executar um controle que refute o oráculo.',
  execution: 'Verificar estado inicial, seletor único e término da operação antes da comparação.',
  review: 'Solicitar reprodução independente e separar fatos observados de inferências.',
  budget: 'Repartir a cota pela criticidade e substituir saídas extensas por excertos sob demanda.',
}

type Category = keyof typeof remedies
type EvaluationStatus = 'blocked' | 'eligible-for-review'
type SealedReport = ReturnType<typeof sealed>
type SealedRun = NonNullable<SealedReport['runs']>[number]

interface Score {
  tp: number
  fp: number
  fn: number
  errors: number
  tokens: number
  ms: number
}

interface EvaluatedArm {
  session: string
  detected: string[]
  score: Score
}

interface EvaluationPair {
  id: string
  family: string
  truth: string[]
  before: unknown
  after: unknown
}

interface PairedScores {
  controls: number
  families: Set<string>
  before: Score[]
  after: Score[]
  lost: string[]
}

interface HistoryEntry {
  previous: string | null
  hash: string
  record: {
    revision?: string
    inputHash?: string
  }
}

function label(value: unknown): string {
  return safeLabel(value, 600).trim()
}

function isKey(value: unknown): value is string {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(value)
}

function isFrozenHash(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{64}$/.test(value)
}

function isKeyList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(isKey) && new Set(value).size === value.length
}

function isMeasurement(value: unknown, minimum: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum
}

function scoreArm(arm: unknown, truth: string[]): EvaluatedArm {
  const message = 'Avaliação exige sessão cega e defeitos adjudicados do conjunto'
  check(isRecord(arm), message)
  const { blind, session, detected, falsePositives, errors, tokens, durationMs } = arm
  check(
    blind === true &&
      isKey(session) &&
      isKeyList(detected) &&
      detected.every((id) => truth.includes(id)),
    message,
  )
  check(
    isMeasurement(falsePositives, 0) &&
      isMeasurement(errors, 0) &&
      isMeasurement(tokens, 1) &&
      isMeasurement(durationMs, 1),
    'Medição inválida',
  )
  return {
    session,
    detected,
    score: {
      tp: detected.length,
      fp: falsePositives,
      fn: truth.length - detected.length,
      errors,
      tokens,
      ms: durationMs,
    },
  }
}

function evaluationPair(value: unknown, ids: Set<string>): EvaluationPair {
  const message = 'Par repetido, sem revisão ou fora da reserva'
  check(isRecord(value), message)
  const { id, family, truth, split, sameBudget, independentReview, evidence, before, after } = value
  check(
    isKey(id) &&
      !ids.has(id) &&
      isKey(family) &&
      isKeyList(truth) &&
      split === 'holdout' &&
      sameBudget === true &&
      independentReview === true &&
      label(evidence),
    message,
  )
  return { id, family, truth, before, after }
}

function scoreUniqueArm(arm: unknown, truth: string[], sessions: Set<string>): EvaluatedArm {
  const result = scoreArm(arm, truth)
  check(!sessions.has(result.session), 'Reutilização de sessão')
  sessions.add(result.session)
  return result
}

function scorePairs(cases: unknown[]): PairedScores {
  const sessions = new Set<string>()
  const ids = new Set<string>()
  const totals: PairedScores = { controls: 0, families: new Set(), before: [], after: [], lost: [] }
  for (const input of cases) {
    const pair = evaluationPair(input, ids)
    ids.add(pair.id)
    totals.families.add(pair.family)
    if (!pair.truth.length) totals.controls++
    const before = scoreUniqueArm(pair.before, pair.truth, sessions)
    const after = scoreUniqueArm(pair.after, pair.truth, sessions)
    totals.before.push(before.score)
    totals.after.push(after.score)
    if (
      before.detected.some((id) => !after.detected.includes(id)) ||
      after.score.fp > before.score.fp
    )
      totals.lost.push(pair.id)
  }
  return totals
}

function combineScores(rows: Score[]) {
  const sum = (key: keyof Score) => rows.reduce((total, row) => total + row[key], 0)
  const tp = sum('tp')
  const fp = sum('fp')
  const fn = sum('fn')
  const tokens = sum('tokens')
  return {
    tp,
    fp,
    fn,
    precision: tp + fp ? tp / (tp + fp) : null,
    recall: tp + fn ? tp / (tp + fn) : null,
    errors: sum('errors'),
    tokens,
    ms: sum('ms'),
    tokensPerHit: tp ? tokens / tp : null,
  }
}

function lacksGain(before: Score, after: Score): boolean {
  return (
    after.tp <= before.tp &&
    after.fp >= before.fp &&
    after.tokens >= before.tokens &&
    after.ms >= before.ms &&
    after.errors >= before.errors
  )
}

function evaluationReasons(totals: PairedScores, before: Score, after: Score): string[] {
  const reasons: string[] = []
  if (totals.before.length < 10 || totals.controls < 2 || totals.families.size < 2 || !after.tp)
    reasons.push('amostra insuficiente')
  if (totals.lost.length || after.errors > before.errors)
    reasons.push('regressão em um ou mais pares')
  if (lacksGain(before, after)) reasons.push('nenhum ganho observado')
  if (
    after.tp === before.tp &&
    after.fp === before.fp &&
    (after.tokens > before.tokens || after.ms > before.ms)
  )
    reasons.push('piora de eficiência sem ganho de detecção')
  return reasons
}

/** Compare separate blind sessions under equivalent budgets. A passing result still requires human review. */
export function evaluate(input: unknown) {
  const versionsMessage = 'Use hashes distintos de versões congeladas'
  check(isRecord(input), versionsMessage)
  const { baseline, candidate, cases } = input
  check(
    isFrozenHash(baseline) && isFrozenHash(candidate) && baseline !== candidate,
    versionsMessage,
  )
  check(
    Array.isArray(cases) && cases.length > 0 && cases.length <= 5000,
    'Faltam pares de validação',
  )

  const totals = scorePairs(cases)
  const before = combineScores(totals.before)
  const after = combineScores(totals.after)
  const reasons = evaluationReasons(totals, before, after)
  const status: EvaluationStatus = reasons.length ? 'blocked' : 'eligible-for-review'
  return {
    baseline,
    candidate,
    pairs: cases.length,
    controls: totals.controls,
    families: totals.families.size,
    before,
    after,
    lost: totals.lost,
    reasons,
    status,
    inputHash: digest(JSON.stringify(cases)),
    at: now(),
  }
}

function isHistoryEntry(entry: unknown): entry is HistoryEntry {
  return (
    isRecord(entry) &&
    (entry.previous === null || typeof entry.previous === 'string') &&
    typeof entry.hash === 'string' &&
    isRecord(entry.record) &&
    (entry.record.revision === undefined || typeof entry.record.revision === 'string') &&
    (entry.record.inputHash === undefined || typeof entry.record.inputHash === 'string')
  )
}

function improvementHistory(file: string, lastHash: string | undefined): HistoryEntry[] {
  const history = existsSync(file) ? read(file) : []
  check(Array.isArray(history) && history.every(isHistoryEntry), 'Histórico alterado')
  check(
    history.every(
      (item, index) =>
        item.previous === (history[index - 1]?.hash ?? null) &&
        item.hash === digest(JSON.stringify([item.previous, item.record])),
    ),
    'Histórico alterado',
  )
  check((lastHash ?? null) === (history.at(-1)?.hash ?? null), 'Histórico divergente')
  return history
}

function isCategory(value: unknown): value is Category {
  return typeof value === 'string' && Object.hasOwn(remedies, value)
}

function inferCategory(run: SealedRun | undefined, hasFinding: boolean): Category {
  if (run?.status === 'error') return 'execution'
  if (run && !run.checked) return 'assertion'
  return hasFinding ? 'review' : 'missing'
}

function optionalIdentifier(value: unknown, message: string): string | undefined {
  check(value === undefined || typeof value === 'string', message)
  return value
}

function proposalDetails(dir: string, report: SealedReport, input: unknown) {
  const message = 'Indique um incidente e a evidência'
  check(isRecord(input), message)
  const run = optionalIdentifier(input.run, 'Experimento ausente ou alterado')
  const finding = optionalIdentifier(input.finding, 'Achado ausente')
  const external = optionalIdentifier(input.external, 'Identificador externo inválido')
  const observation = label(input.observation)
  const evidence = label(input.evidence)
  const experiment = report.runs?.find((entry) => entry.id === run)
  const hasFinding = report.findings.some((entry) => entry.id === finding)
  check((experiment || hasFinding || isKey(external)) && observation && evidence, message)
  if (run)
    check(
      experiment?.resultHash &&
        digest(readFileSync(join(dir, run, 'result.json'))) === experiment.resultHash,
      'Experimento ausente ou alterado',
    )
  if (finding) check(hasFinding, 'Achado ausente')
  if (external) check(isKey(external), 'Identificador externo inválido')
  const cause = input.category ?? inferCategory(experiment, hasFinding)
  check(isCategory(cause), 'Categoria desconhecida')
  return { run, finding, external, cause, observation, evidence, suggestion: remedies[cause] }
}

function proposeImprovement(
  ctx: RunContext,
  report: SealedReport,
  history: HistoryEntry[],
  input: unknown,
) {
  const { run, finding, external, cause, observation, evidence, suggestion } = proposalDetails(
    ctx.dir,
    report,
    input,
  )
  const { reportHash } = ctx.state
  const revision = digest(
    JSON.stringify([reportHash, cause, suggestion, observation, run, finding, external]),
  )
  check(!history.some(({ record }) => record.revision === revision), 'Proposta já registrada')
  return {
    kind: 'proposal' as const,
    revision,
    at: now(),
    reportHash,
    run,
    finding,
    external,
    cause,
    observation,
    evidence,
    suggestion,
    status: 'draft' as const,
  }
}

function evaluateProposal(history: HistoryEntry[], input: unknown) {
  check(isRecord(input) && typeof input.proposal === 'string', 'Proposta desconhecida')
  const { proposal } = input
  check(
    history.some(({ record }) => record.revision === proposal),
    'Proposta desconhecida',
  )
  const result = evaluate(input)
  check(
    !history.some(({ record }) => record.inputHash === result.inputHash),
    'Avaliação já registrada',
  )
  return { kind: 'evaluation' as const, proposal, ...result }
}

/** Append a proposal or paired evaluation to the verified improvement history. */
export function improve(ctx: RunContext, command: 'learn' | 'evaluate', input: unknown) {
  const { dir, state } = ctx
  const report = sealed(ctx)
  const file = join(dir, 'improvements.json')
  const history = improvementHistory(file, state.improvementHash)
  const record =
    command === 'learn'
      ? proposeImprovement(ctx, report, history, input)
      : evaluateProposal(history, input)
  const previous = history.at(-1)?.hash ?? null
  const hash = digest(JSON.stringify([previous, record]))
  save(file, [...history, { record, previous, hash }])
  state.improvementHash = hash
  state.improvement = { count: history.length + 1, status: record.status, at: record.at }
  return record
}
