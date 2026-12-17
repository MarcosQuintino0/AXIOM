import { redact } from '../../context/safety.js'
import { isPriority, type OmittedRisks, type Risk } from '../../contracts/planning.js'
import { requireThat as check } from '../../core/shared/assertions.js'
import { now } from '../../core/shared/clock.js'
import { normalizeFlow } from '../flows.js'
import type { PlanningContext, RiskInput } from './types.js'

/** Maximum UTF-16 code units kept for each risk text field after redaction and trimming. */
const LIMITS = { title: 400, reason: 4096, area: 400, source: 400 } as const
type TextField = keyof typeof LIMITS
type RiskText = Record<TextField, string>
const FIELDS: readonly TextField[] = ['title', 'reason', 'area', 'source']
const LABELS: Record<TextField, string> = {
  title: 'Título do risco',
  reason: 'Motivo do risco',
  area: 'Área do risco',
  source: 'Origem do risco',
}

const clean = (v: unknown) => (typeof v === 'string' ? redact(v).trim() : '')
const key = (s: string) => s.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim()

function riskText(input: RiskInput): RiskText {
  return {
    title: clean(input.title),
    reason: clean(input.reason),
    area: clean(input.area === undefined ? 'geral' : input.area),
    source: clean(input.source),
  }
}

function oversizedField(text: RiskText): TextField | undefined {
  return FIELDS.find((field) => text[field].length > LIMITS[field])
}

function attachFlow(existing: Risk[], index: number, edge: ReturnType<typeof normalizeFlow>) {
  const current = existing[index]
  if (!current || !edge) return
  check(
    !current.flow || JSON.stringify(current.flow) === JSON.stringify(edge),
    'Fluxo já registrado para esse risco',
  )
  existing[index] = { ...current, flow: edge }
}

function register(existing: Risk[], input: RiskInput, text: RiskText) {
  const { priority = 'medium', after = [], origin, flow } = input
  check(
    text.title && text.reason && text.area && isPriority(priority),
    'Informe título, área, motivo e prioridade válida',
  )
  check(
    Array.isArray(after) && after.every((id) => existing.some((c) => c.id === id)),
    'Risco relacionado desconhecido',
  )
  const edge = normalizeFlow(flow)
  const matching = existing.findIndex(
    (c) => key(c.title) === key(text.title) && key(c.area) === key(text.area),
  )
  if (existing[matching]) {
    attachFlow(existing, matching, edge)
    return
  }
  check(existing.length < 100, 'Limite de 100 riscos')
  existing.push({
    id: 'R' + (existing.length + 1),
    title: text.title,
    reason: text.reason,
    priority,
    area: text.area,
    source: text.source,
    after: [...new Set(after)],
    origin,
    at: now(),
    ...(edge ? { flow: edge } : {}),
  })
}

/**
 * Append a risk once, preserving the first declaration and allowing compatible flow details.
 * Text is redacted and trimmed before its length is checked; an oversized field is rejected
 * with a message that states the limit without repeating the submitted text.
 */
export function addRisk(existing: Risk[], input: RiskInput) {
  const text = riskText(input)
  const excess = oversizedField(text)
  if (excess)
    throw new Error(`${LABELS[excess]} excede o limite de ${LIMITS[excess]} unidades UTF-16`)
  register(existing, input, text)
}

/** Register generated risks, skipping oversized ones and returning how many were skipped. */
function addGenerated(existing: Risk[], inputs: RiskInput[]): number {
  let skipped = 0
  for (const input of inputs) {
    const text = riskText(input)
    if (oversizedField(text) === undefined) register(existing, input, text)
    else skipped++
  }
  return skipped
}

/** Bound automatic suggestions before deduplication, keeping ticket criteria ahead of impacts. */
export function seedRisks({ mission, state }: PlanningContext, existing: Risk[]): OmittedRisks {
  const criteria: unknown[] = mission.ticket?.acceptanceCriteria ?? []
  const impact:
    | {
        risks?: (RiskInput & { id: string; changes: string[] })[]
        changes: { id: string; source: string }[]
      }
    | undefined = state.analysis
  const impactRisks = impact?.risks ?? []
  const criteriaInputs = criteria.slice(0, 12).map((title, i): RiskInput => ({
    title,
    priority: 'high',
    source: 'critério ' + (i + 1),
    area: 'aceite',
    reason: 'Critério de aceite declarado',
    origin: 'ticket',
  }))
  const impactInputs = impactRisks.slice(0, 16).map((risk): RiskInput => ({
    title: risk.title,
    reason: risk.reason,
    priority: risk.priority,
    source: risk.id,
    area: impact?.changes.find((c) => risk.changes.includes(c.id))?.source ?? 'impacto',
    origin: 'impact',
  }))
  const skippedCriteria = addGenerated(existing, criteriaInputs)
  const skippedImpact = addGenerated(existing, impactInputs)
  return {
    criteria: Math.max(0, criteria.length - 12) + skippedCriteria,
    impact: Math.max(0, impactRisks.length - 16) + skippedImpact,
    ...(skippedCriteria || skippedImpact
      ? { oversized: { criteria: skippedCriteria, impact: skippedImpact } }
      : {}),
  }
}
