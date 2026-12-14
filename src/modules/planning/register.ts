import { safeLabel } from '../../context/safety.js'
import { isPriority, type OmittedRisks, type Risk } from '../../contracts/planning.js'
import { requireThat as check } from '../../core/shared/assertions.js'
import { now } from '../../core/shared/clock.js'
import { normalizeFlow } from '../flows.js'
import type { PlanningContext, RiskInput } from './types.js'

const clean = (v: unknown) => safeLabel(v, 400).trim()
const key = (s: string) => s.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim()

function attachFlow(existing: Risk[], index: number, edge: ReturnType<typeof normalizeFlow>) {
  const current = existing[index]
  if (!current || !edge) return
  check(
    !current.flow || JSON.stringify(current.flow) === JSON.stringify(edge),
    'Fluxo já registrado para esse risco',
  )
  existing[index] = { ...current, flow: edge }
}

/** Append a risk once, preserving the first declaration and allowing compatible flow details. */
export function addRisk(existing: Risk[], input: RiskInput) {
  const {
    title,
    reason,
    priority = 'medium',
    area = 'geral',
    source,
    after = [],
    origin,
    flow,
  } = input
  const name = clean(title),
    rationale = clean(reason),
    group = clean(area)
  check(
    name && rationale && group && isPriority(priority),
    'Informe título, área, motivo e prioridade válida',
  )
  check(
    Array.isArray(after) && after.every((id) => existing.some((c) => c.id === id)),
    'Risco relacionado desconhecido',
  )
  const edge = normalizeFlow(flow)
  const matching = existing.findIndex(
    (c) => key(c.title) === key(name) && key(c.area) === key(group),
  )
  if (existing[matching]) {
    attachFlow(existing, matching, edge)
    return
  }
  check(existing.length < 100, 'Limite de 100 riscos')
  existing.push({
    id: 'R' + (existing.length + 1),
    title: name,
    reason: rationale,
    priority,
    area: group,
    source: clean(source),
    after: [...new Set(after)],
    origin,
    at: now(),
    ...(edge ? { flow: edge } : {}),
  })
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
  const omitted = {
    criteria: Math.max(0, criteria.length - 12),
    impact: Math.max(0, impactRisks.length - 16),
  }
  for (const [i, title] of criteria.slice(0, 12).entries())
    addRisk(existing, {
      title,
      priority: 'high',
      source: 'critério ' + (i + 1),
      area: 'aceite',
      reason: 'Critério de aceite declarado',
      origin: 'ticket',
    })
  for (const risk of impactRisks.slice(0, 16))
    addRisk(existing, {
      title: risk.title,
      reason: risk.reason,
      priority: risk.priority,
      source: risk.id,
      area: impact?.changes.find((c) => risk.changes.includes(c.id))?.source ?? 'impacto',
      origin: 'impact',
    })

  return omitted
}
