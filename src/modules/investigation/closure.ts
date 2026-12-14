import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'

import type { ExperimentResult, RunRecord } from '../../contracts/planning.js'
import { checkOutput, writeArtifact } from '../../core/persistence/artifacts.js'
import { verified } from '../../core/persistence/evidence.js'
import { save } from '../../core/persistence/json.js'
import { arrayOf, isRecord, requireThat } from '../../core/shared/assertions.js'
import { now } from '../../core/shared/clock.js'
import { digest } from '../../core/shared/hash.js'
import type { RunContext, RunState } from '../../core/types.js'
import { reproductionGuide } from '../guide/model.js'
import { guidePage } from '../guide/render.js'
import { checksProduct, schedule } from '../planning.js'
import { html } from '../report.js'
import type { RecordedFinding } from '../report-types.js'

const FINDING_TEXT = [
  'title',
  'expected',
  'source',
  'observed',
  'alternative',
  'impact',
  'steps',
] as const
const FAILURE_FIELDS = ['step', 'action', 'operator', 'actual', 'expected'] as const
const PRODUCT_OBSERVATIONS = new Set([
  'text',
  'snapshot',
  'api',
  'download',
  'cells',
  'database',
  'geometry',
  'inspect',
  'controls',
])

interface FindingInput extends Omit<RecordedFinding, 'id' | 'replay'> {
  alternative: string
  replay?: string | undefined
  cause?: unknown
  guide?: unknown
}

function isText(value: unknown): value is string {
  return typeof value === 'string'
}

function validateFinding(value: unknown): asserts value is FindingInput {
  requireThat(isRecord(value), 'Campo obrigatório: title')
  for (const field of FINDING_TEXT) {
    const text = value[field]
    requireThat(isText(text) && text.trim(), 'Campo obrigatório: ' + field)
  }
  requireThat(isText(value.run), 'Indique execução com hipótese e observação válida')
  requireThat(value.replay === undefined || isText(value.replay), 'Replay incompatível')
}

function reportInput(value: unknown) {
  requireThat(isRecord(value), 'Campo obrigatório: summary')
  const { summary, limitations, discarded } = value
  const findings: unknown = value.findings
  requireThat(isText(summary) && summary.trim(), 'Campo obrigatório: summary')
  requireThat(Array.isArray(findings), 'findings deve ser uma lista')
  requireThat(arrayOf(limitations, isText), 'limitations deve ser uma lista')
  requireThat(arrayOf(discarded, isText), 'discarded deve ser uma lista')
  const entries: unknown[] = findings
  return { summary, findings: entries, limitations, discarded }
}

function sameFailure(result: ExperimentResult, other: ExperimentResult): boolean {
  const failure = result.error
  const comparison = other.error
  return (
    failure?.action === 'assert' &&
    other.status === 'failed' &&
    comparison !== undefined &&
    FAILURE_FIELDS.every(
      (field) =>
        Object.hasOwn(failure, field) &&
        Object.hasOwn(comparison, field) &&
        isDeepStrictEqual(failure[field], comparison[field]),
    )
  )
}

function findingEvidence({ state, dir }: RunContext, finding: FindingInput) {
  requireThat(
    typeof finding.run === 'string' && /^E[1-9]\d*$/.test(finding.run),
    'Indique execução com hipótese e observação válida. Use um único ID por relato, como E2. Cite controles em steps ou observed.',
  )
  const run = state.runs.find(({ id }) => id === finding.run)
  requireThat(!run?.incompleteNetwork, 'Confirme o resultado com as regras de rede concluídas')
  requireThat(
    run?.resultHash && ['failed', 'passed'].includes(run.status) && run.statement,
    'Indique execução com hipótese e observação válida',
  )
  const result = verified(dir, run, 'result')
  const plan = verified(dir, run, 'plan')
  const reached = run.status === 'passed' ? plan.steps.length : (result.error?.step ?? 0)
  requireThat(
    plan.steps
      .slice(0, reached)
      .some(
        ({ action }, index) => PRODUCT_OBSERVATIONS.has(action) || checksProduct(plan, index + 1),
      ),
    'Relato sem observação do produto',
  )
  return { run, plan, result }
}

function validateReplay(
  { dir, state }: RunContext,
  finding: FindingInput,
  { run, plan, result }: ReturnType<typeof findingEvidence>,
): RunRecord | undefined {
  const repeat = state.runs.find(({ id, replayOf }) => id === finding.replay && replayOf === run.id)
  if (!finding.replay) return repeat

  requireThat(
    repeat?.resultHash && !repeat.incompleteNetwork && repeat.status === run.status,
    'Replay incompatível',
  )
  const comparison = verified(dir, repeat, 'result')
  requireThat(
    isDeepStrictEqual(plan, verified(dir, repeat, 'plan')),
    'O plano do replay divergiu do original',
  )
  if (run.status === 'failed') {
    requireThat(
      sameFailure(result, comparison),
      'O replay falhou em outro passo ou com outro valor. Retire replay e registre a diferença nas limitações.',
    )
  }
  return repeat
}

function recordReplayLimitations(
  { dir, state }: RunContext,
  { run, result }: ReturnType<typeof findingEvidence>,
  repeat: RunRecord | undefined,
  limitations: Set<string>,
): void {
  if (result.status !== 'failed') return
  for (const attempt of state.runs.filter(({ replayOf }) => replayOf === run.id)) {
    if (attempt === repeat) continue
    if (
      !attempt.resultHash ||
      attempt.incompleteNetwork ||
      !sameFailure(result, verified(dir, attempt, 'result'))
    ) {
      limitations.add(
        'A tentativa ' +
          attempt.id +
          ' não confirmou a mesma falha de ' +
          run.id +
          '. Confira os dois resultados.',
      )
    }
  }
}

function reportedFinding(
  context: RunContext,
  input: unknown,
  index: number,
  limitations: Set<string>,
) {
  validateFinding(input)
  const evidence = findingEvidence(context, input)
  const repeat = validateReplay(context, input, evidence)
  recordReplayLimitations(context, evidence, repeat, limitations)
  const { title, expected, source, observed, alternative, impact, steps, run, replay, cause } =
    input
  return {
    id: 'F' + (index + 1),
    guide: reproductionGuide(context, input, evidence.plan, evidence.result),
    title,
    expected,
    source,
    observed,
    alternative,
    impact,
    steps,
    run,
    replay,
    cause,
    state: repeat ? 'replay pendente de revisão' : 'divergência observada',
  }
}

function reviewSummary(coverage: RunState['coverage']) {
  if (!coverage) return {}
  return {
    decisions: coverage.decisions,
    reviews: coverage.reviews.map(({ id, automatic, throughRun, next }) => ({
      id,
      automatic: Boolean(automatic),
      throughRun,
      next: next ? { kind: next.kind, subject: next.subject, action: next.next } : null,
    })),
  }
}

function buildReport(
  context: RunContext,
  input: ReturnType<typeof reportInput>,
  findings: ReturnType<typeof reportedFinding>[],
  limitations: Set<string>,
) {
  const { state, mission } = context
  const { cases, flows, portfolio } = schedule(context)
  return {
    schema: 1,
    id: state.id,
    mission: mission.prompt ?? mission.ticket?.title ?? '',
    mode: mission.mode,
    version: mission.version ?? 'não verificada',
    environment: mission.environment,
    started: state.opened,
    closed: now(),
    summary: input.summary,
    coverage: cases,
    ...reviewSummary(state.coverage),
    ...(portfolio ? { portfolio: { ...portfolio, next: [] } } : {}),
    ...(flows ? { flows: { ...flows, next: null } } : {}),
    limitations: [...limitations],
    discarded: input.discarded,
    findings,
    hypotheses: state.hypotheses,
    runs: state.runs,
    executions: state.runs.length,
    actions: state.runs.reduce((total, { steps }) => total + steps, 0),
  }
}

function publishReport({ dir, state }: RunContext, report: ReturnType<typeof buildReport>): void {
  const guides = report.findings.map((finding) => ({
    path: join(dir, finding.id + '.html'),
    finding,
  }))
  const jsonPath = join(dir, 'report.json')
  const htmlPath = join(dir, 'report.html')
  for (const path of [jsonPath, htmlPath, ...guides.map(({ path }) => path)]) checkOutput(path)

  for (const { path, finding } of guides) writeArtifact(path, guidePage(report, finding))
  writeArtifact(htmlPath, html(report))
  save(jsonPath, report)
  state.closed = report.closed
  state.reportHash = digest(readFileSync(jsonPath))
}

/** Validate and seal the report before marking the session closed. */
export function close(context: RunContext, value: unknown) {
  requireThat(!context.state.closed, 'Sessão já encerrada')
  const input = reportInput(value)
  const limitations = new Set(input.limitations)
  const findings = input.findings.map((finding, index) =>
    reportedFinding(context, finding, index, limitations),
  )
  const report = buildReport(context, input, findings, limitations)
  publishReport(context, report)
  return report
}
