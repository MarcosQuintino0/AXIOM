import { checked, closed, count, textValue } from '../../observatory/validation.js'

export interface LabTarget {
  skill: string
  caseId: string
  capability: string
  repetition: number
  critical: boolean
  kind: 'activation' | 'handoff' | 'behavior'
}

export interface LabObservation extends LabTarget {
  selectedCorrectly: boolean
  outputValid: boolean
  withinScope: boolean
  supported: boolean
  passed: boolean
}

export interface LabBatch {
  version: string
  model: string
  protocol: string
  sample: string
  stage: 'development' | 'holdout'
  expected: LabTarget[]
  observations: LabObservation[]
}

const flag = { type: 'boolean' }
const target = {
  skill: textValue,
  caseId: textValue,
  capability: textValue,
  repetition: { ...count, minimum: 1 },
  critical: flag,
  kind: { enum: ['activation', 'handoff', 'behavior'] },
}
const observation = closed({
  ...target,
  selectedCorrectly: flag,
  outputValid: flag,
  withinScope: flag,
  supported: flag,
  passed: flag,
})
const schema = closed({
  version: textValue,
  model: textValue,
  protocol: textValue,
  sample: textValue,
  stage: { enum: ['development', 'holdout'] },
  expected: { type: 'array', items: closed(target) },
  observations: { type: 'array', items: observation },
})

/** Keep case and repetition boundaries unambiguous even when a label contains punctuation. */
export function identity(item: LabTarget) {
  return JSON.stringify([item.skill, item.caseId, item.repetition])
}

/** Compare the predeclared grouping and severity, never data chosen by the observer. */
export function sameDefinition(first: LabTarget, second: LabTarget) {
  return (
    first.capability === second.capability &&
    first.kind === second.kind &&
    first.critical === second.critical
  )
}

function planSample(expected: LabTarget[], issues: string[]) {
  const plan = new Map<string, LabTarget>()
  const definitions = new Map<string, LabTarget>()
  if (!expected.length) issues.push('Empty sample')
  for (const row of expected) {
    const key = identity(row)
    const caseKey = JSON.stringify([row.skill, row.caseId])
    const prior = definitions.get(caseKey)
    if (prior && !sameDefinition(prior, row)) issues.push('Conflicting case definition ' + caseKey)
    if (plan.has(key)) issues.push('Duplicate target ' + key)
    else plan.set(key, row)
    definitions.set(caseKey, row)
  }
  return plan
}

/** Decode a saved, self-contained batch before calculating pairs. */
export function parseBatch(value: unknown) {
  return checked<LabBatch>(value, schema, 'Lab batch')
}

// Directed exercises identify the assigned skill up front. Never infer this scope from missing rows.
function protocolScope(batch: LabBatch) {
  const planned = /^behavior-v1 \/ [0-9a-f]{64} \/ reviewer \S[^\r\n]*$/.test(batch.protocol)
  const historical =
    batch.stage === 'development' && /^behavior-v1 \/ reviewer \S[^\r\n]*$/.test(batch.protocol)
  return planned || historical ? ('behavior' as const) : ('combined' as const)
}

function checkDirected(batch: LabBatch, issues: string[]) {
  if (batch.expected.some((row) => row.kind !== 'behavior'))
    issues.push('Directed behavior protocol cannot include routing targets')
  if (batch.observations.some((row) => !row.selectedCorrectly))
    issues.push('Directed behavior protocol cannot attribute an incorrect selection')
}

/** Reject malformed inputs. Retain diagnostics and only unambiguous observations in partial reports. */
export function indexBatch(batch: LabBatch) {
  parseBatch(batch)
  const issues: string[] = []
  const plan = planSample(batch.expected, issues)
  const scope = protocolScope(batch)
  if (scope === 'behavior') checkDirected(batch, issues)
  const observations = new Map<string, LabObservation>()
  const seen = new Set<string>()
  for (const row of batch.observations) {
    const key = identity(row)
    const expected = plan.get(key)
    if (seen.has(key)) {
      issues.push('Duplicate observation ' + key)
      observations.delete(key)
    } else if (!expected) issues.push('Unexpected observation ' + key)
    else if (!sameDefinition(row, expected)) issues.push('Changed case definition ' + key)
    else observations.set(key, row)
    seen.add(key)
  }
  for (const key of plan.keys()) {
    if (!seen.has(key)) issues.push('Missing observation ' + key)
  }
  return { scope, plan, observations, issues }
}
export type IndexedBatch = ReturnType<typeof indexBatch>
