import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import type { RunRecord } from '../contracts/planning.js'
import { read, save } from '../core/persistence/json.js'
import { normalizeVersionLabel } from '../core/persistence/version.js'
import { isRecord, requireThat as check } from '../core/shared/assertions.js'
import { now } from '../core/shared/clock.js'
import { digest } from '../core/shared/hash.js'
import type { RunContext } from '../core/types.js'
import type { RecordedFinding, ReportSnapshot } from './report-types.js'

type ReviewFinding = Pick<RecordedFinding, 'id' | 'title'> & Partial<RecordedFinding>
type ReviewRun = Pick<RunRecord, 'id'> &
  Partial<Pick<RunRecord, 'started' | 'resultHash' | 'status' | 'checked'>>
type SealedReport = Partial<Pick<ReportSnapshot, 'id' | 'environment' | 'version'>> & {
  findings: ReviewFinding[]
  runs?: ReviewRun[] | null
}

type Verdict = 'confirmed' | 'refuted' | 'inconclusive'

interface ReviewDecision {
  finding: string
  verdict: Verdict
  reason: string
  reviewer: string
  reproduction: string
  issue?: string
}

export interface ReviewRecord extends ReviewDecision {
  at: string
  reportHash: string
}

function hasOptionalStrings(value: Record<string, unknown>, keys: string[]): boolean {
  return keys.every((key) => value[key] === undefined || typeof value[key] === 'string')
}

function isReviewFinding(value: unknown): value is ReviewFinding {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.title === 'string' &&
    hasOptionalStrings(value, [
      'steps',
      'source',
      'expected',
      'observed',
      'impact',
      'run',
      'replay',
    ])
  )
}

function isReviewRun(value: unknown): value is ReviewRun {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    hasOptionalStrings(value, ['started', 'resultHash', 'status']) &&
    (value.checked === undefined || typeof value.checked === 'boolean')
  )
}

function isSealedReport(value: unknown): value is SealedReport {
  return (
    isRecord(value) &&
    hasOptionalStrings(value, ['id', 'environment', 'version']) &&
    Array.isArray(value.findings) &&
    value.findings.every(isReviewFinding) &&
    (value.runs == null || (Array.isArray(value.runs) && value.runs.every(isReviewRun)))
  )
}

function readSealedReport({ dir, state }: RunContext) {
  check(state.closed, 'Relato aberto ou alterado')
  const bytes = readFileSync(join(dir, 'report.json'))
  const reportHash = digest(bytes)
  check(reportHash === state.reportHash, 'Relato aberto ou alterado')
  const report = normalizeVersionLabel(JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, '')))
  check(isSealedReport(report), 'Relato inválido')
  return { report, reportHash }
}

/** Read the sealed report from the same bytes used to verify its recorded digest. */
export function sealed(ctx: RunContext): SealedReport {
  return readSealedReport(ctx).report
}

function reportFinding(report: SealedReport, id: unknown): ReviewFinding {
  const finding = report.findings.find((entry) => entry.id === id)
  check(finding, 'Achado ausente')
  return finding
}

/** Provide independent reviewers with the reproduction details and sealed evidence references. */
export function handoff(ctx: RunContext, id: string) {
  const report = sealed(ctx)
  const finding = reportFinding(report, id)
  const { title, steps, source, expected, observed, impact } = finding
  const citedRuns = [steps, observed, source].join(' ').match(/\bE\d+\b/g) ?? []
  const ids = new Set([finding.run, finding.replay, ...citedRuns].filter(Boolean))
  const evidence = (report.runs ?? [])
    .filter((run) => ids.has(run.id))
    .map((run) => ({
      id: run.id,
      plan: run.id + '/plan.json',
      observations: run.id + '/result.json',
      resultHash: run.resultHash,
      at: run.started,
    }))
  return {
    title,
    steps,
    source,
    expected,
    observed,
    impact,
    environment: report.environment,
    version: report.version,
    session: report.id,
    setup:
      ctx.mission?.setup ??
      'Restaurar os dados de início da sessão com o operador antes de repetir as ações.',
    evidenceRoot: '.qa/',
    evidence,
  }
}

function isVerdict(value: unknown): value is Verdict {
  return value === 'confirmed' || value === 'refuted' || value === 'inconclusive'
}

function isReviewRecord(value: unknown): value is ReviewRecord {
  return (
    isRecord(value) &&
    isVerdict(value.verdict) &&
    typeof value.finding === 'string' &&
    typeof value.reportHash === 'string' &&
    typeof value.at === 'string' &&
    typeof value.reason === 'string' &&
    typeof value.reviewer === 'string' &&
    typeof value.reproduction === 'string' &&
    (value.issue === undefined || typeof value.issue === 'string')
  )
}

/** Read and validate the recorded verdicts in their original append order. */
export function readReviewHistory(file: string): ReviewRecord[] {
  const history = read(file)
  check(Array.isArray(history) && history.every(isReviewRecord), 'Histórico de revisão inválido')
  return history
}

function isNonBlank(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function reviewDecision(input: unknown, report: SealedReport): ReviewDecision {
  check(isRecord(input), 'Veredito inválido')
  const { verdict, reason, reviewer, reproduction, issue } = input
  const { id: finding } = reportFinding(report, input.finding)
  check(isVerdict(verdict), 'Veredito inválido')
  check(
    isNonBlank(reason) && isNonBlank(reviewer) && isNonBlank(reproduction),
    'Indique revisor, evidência independente e motivo',
  )
  check(
    issue === undefined || (typeof issue === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(issue)),
    'Identificador de problema inválido',
  )
  return { ...(issue ? { issue } : {}), finding, verdict, reason, reviewer, reproduction }
}

/** Append a verdict for the verified report revision while retaining all earlier decisions. */
export function review(ctx: RunContext, input: unknown): ReviewRecord {
  const { report, reportHash } = readSealedReport(ctx)
  const decision = reviewDecision(input, report)
  const file = join(ctx.dir, 'reviews.json')
  const previous = existsSync(file) ? readReviewHistory(file) : []
  const record = { ...decision, at: now(), reportHash }
  save(file, [...previous, record])
  return record
}

function knowledgeRule(input: Record<string, unknown>) {
  const { rule, applies, source, version, expires } = input
  check(
    isNonBlank(rule) &&
      isNonBlank(applies) &&
      isNonBlank(source) &&
      isNonBlank(version) &&
      isNonBlank(expires),
    'Preencha regra, aplicabilidade, origem, versão e validade',
  )
  check(Date.parse(expires) > Date.now(), 'Regra sem validade futura')
  return { rule, applies, source, version, expires }
}

/** Draft a dated rule from a finding whose latest verdict confirms the sealed revision. */
export function exportKnowledge(ctx: RunContext, input: unknown) {
  const { report, reportHash } = readSealedReport(ctx)
  check(isRecord(input), 'Preencha regra, aplicabilidade, origem, versão e validade')
  const { id: finding, title } = reportFinding(report, input.finding)
  const previous = readReviewHistory(join(ctx.dir, 'reviews.json')).findLast(
    (decision) => decision.finding === finding,
  )
  check(
    previous?.verdict === 'confirmed' && previous.reportHash === reportHash,
    'Exige revisão confirmada vigente',
  )
  return {
    schema: 1,
    ...knowledgeRule(input),
    reviewer: previous.reviewer,
    provenance: { reportHash, finding, title, reviewedAt: previous.at },
  }
}
