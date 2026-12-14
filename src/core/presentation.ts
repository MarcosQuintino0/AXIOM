import type { Observation, RiskEvidence } from '../contracts/planning.js'

const TOTAL_EVIDENCE_CHARACTERS = 12_000
const MAX_VALUE_CHARACTERS = 6_000
const DEDUPLICATION_CHARACTER_THRESHOLD = 100
const RECENT_DIAGNOSTIC_LOGS = 4

type EvidenceReference = number | 'final'
type PresentedRiskEvidence = Pick<RiskEvidence, 'risk' | 'step' | 'outcome'>
type EvidenceObservation = Pick<Observation, 'step' | 'value' | 'saveAs'> & {
  action?: Observation['action'] | undefined
}

export interface EvidenceLog {
  type: string
  message?: string | undefined
}

export interface NetworkWarning {
  message: string
  session?: string | undefined
}

interface EvidenceResult {
  id?: string | undefined
  status?: string | undefined
  observations?: readonly EvidenceObservation[] | null | undefined
  finalSnapshot?: unknown
  riskEvidence?: readonly PresentedRiskEvidence[] | null | undefined
  uncheckedAssertions?: readonly number[] | undefined
  error?: unknown
  message?: string | undefined
  unsettledNetwork?: readonly NetworkWarning[] | null | undefined
  logs?: readonly EvidenceLog[] | null | undefined
  durationMs?: number | undefined
  remainingRuns?: number | undefined
}

export interface PresentedObservation {
  step: number
  action: string | undefined
  value: unknown
  saveAs: string | undefined
}

interface CompactEvidence extends Required<
  Pick<EvidenceResult, 'id' | 'status' | 'uncheckedAssertions' | 'durationMs' | 'remainingRuns'>
> {
  riskEvidence?: PresentedRiskEvidence[]
  observations: PresentedObservation[] | undefined
  passedAssertions?: number[]
  finalSnapshot: unknown
  error: unknown
  unsettledNetwork?: readonly NetworkWarning[]
  logs: EvidenceLog[] | undefined
}

interface EvidenceCompaction {
  experimentId: string | undefined
  remainingCharacters: number
  firstReferenceByContent: Map<string, EvidenceReference>
}

function evidenceProperty(value: unknown, property: 'aria' | 'status'): unknown {
  if ((typeof value === 'object' && value !== null) || typeof value === 'function') {
    const propertyValue: unknown = Reflect.get(value, property)
    return propertyValue
  }
  return undefined
}

function compactValue(
  value: unknown,
  reference: EvidenceReference,
  compaction: EvidenceCompaction,
): unknown {
  const serialized = JSON.stringify(value)
  if (!serialized) return value

  const characters = serialized.length
  if (characters > DEDUPLICATION_CHARACTER_THRESHOLD || evidenceProperty(value, 'aria')) {
    const firstReference = compaction.firstReferenceByContent.get(serialized)
    if (firstReference !== undefined) return { sameAs: firstReference }
    compaction.firstReferenceByContent.set(serialized, reference)
  }

  if (characters > Math.min(compaction.remainingCharacters, MAX_VALUE_CHARACTERS)) {
    const experimentCommand = 'evidence ' + String(compaction.experimentId)
    const status = evidenceProperty(value, 'status')
    return {
      omitted: true,
      characters,
      read: reference === 'final' ? experimentCommand : experimentCommand + ' ' + reference,
      ...(status !== undefined ? { status } : {}),
    }
  }

  compaction.remainingCharacters -= characters
  return value
}

function compactObservations(
  observations: EvidenceResult['observations'],
  compaction: EvidenceCompaction,
): { observations: PresentedObservation[] | undefined; passedAssertions: number[] } {
  const passedAssertions: number[] = []
  if (!observations) return { observations: undefined, passedAssertions }

  const presented: PresentedObservation[] = []
  observations.forEach(({ action, step, value, saveAs }) => {
    if (action === 'assert') {
      passedAssertions.push(step)
    } else if (value !== undefined) {
      presented.push({ step, action, value: compactValue(value, step, compaction), saveAs })
    }
  })
  return { observations: presented, passedAssertions }
}

function hasOnlyApiEvidence(observations: EvidenceResult['observations']): boolean {
  if (!observations) return false
  return (
    observations.some(({ action }) => action === 'api') &&
    observations.every(({ action }) => action === 'api' || action === 'assert')
  )
}

/**
 * Present a run within the observation budget while leaving its source evidence intact.
 * Omitted values carry an evidence command, and repeated values reference their first occurrence.
 */
export function concise(result: EvidenceResult): CompactEvidence {
  const compaction: EvidenceCompaction = {
    experimentId: result.id,
    remainingCharacters: TOTAL_EVIDENCE_CHARACTERS,
    firstReferenceByContent: new Map<string, EvidenceReference>(),
  }
  const { observations, passedAssertions } = compactObservations(result.observations, compaction)
  return {
    id: result.id,
    status: result.status,
    ...(result.riskEvidence
      ? {
          riskEvidence: result.riskEvidence.map(({ risk, step, outcome }) => ({
            risk,
            step,
            outcome,
          })),
        }
      : {}),
    uncheckedAssertions: result.uncheckedAssertions,
    observations,
    ...(passedAssertions.length ? { passedAssertions } : {}),
    finalSnapshot: hasOnlyApiEvidence(result.observations)
      ? undefined
      : compactValue(result.finalSnapshot, 'final', compaction),
    error: result.error ?? result.message,
    ...(result.unsettledNetwork?.length ? { unsettledNetwork: result.unsettledNetwork } : {}),
    logs: result.logs
      ?.filter(({ type }) => /error|warning/i.test(type))
      .slice(-RECENT_DIAGNOSTIC_LOGS),
    durationMs: result.durationMs,
    remainingRuns: result.remainingRuns,
  }
}
