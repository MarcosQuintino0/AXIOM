import { isDeepStrictEqual } from 'node:util'

import { type ExperimentStep, isRecord as record } from '../../contracts/planning.js'
import { digest } from '../../core/shared/hash.js'
import { recordComparison } from '../challenges.js'
import { addObservation } from '../interactions.js'
import type { OperationAudit, SourceValue, StepRef } from './types.js'
import type { MatchedAssertion } from './values.js'

function stringShape(value: string) {
  if (value === '') return 'empty'
  return value.trim() ? 'text' : 'blank'
}

function simpleShape(value: unknown) {
  if (typeof value === 'string') return stringShape(value)
  if (typeof value === 'number')
    return value === 0
      ? 'zero'
      : [Math.sign(value), Number.isInteger(value) ? 'integer' : 'fraction']
  if (typeof value === 'boolean') return value
  return typeof value
}

// Measure diversity of checked request bodies, never the number of paths
// through the implementation. Do not persist text, field names or hashes.
function shape(value: unknown, depth = 0): unknown {
  if (depth >= 12) return '…'
  if (value === null) return 'null'
  if (Array.isArray(value)) return ['list', ...value.map((v) => shape(v, depth + 1))]
  if (record(value))
    return [
      'object',
      ...Object.keys(value)
        .sort()
        .map((k) => [k, shape(value[k], depth + 1)]),
    ]

  return simpleShape(value)
}

function simpleRequest(request: ExperimentStep, operand: SourceValue) {
  const status = record(operand.source.value) ? operand.source.value.status : undefined
  return (
    typeof status === 'number' &&
    status >= 200 &&
    status < 300 &&
    ['GET', 'POST'].includes(request.method ?? 'GET') &&
    !request.headers &&
    !request.query &&
    !request.pathSegments?.some((part) => part && typeof part === 'object')
  )
}

export interface ComparisonContext {
  steps: ExperimentStep[]
  batch: boolean
  contexts: Map<number, string>
}

function setupKey(
  { contexts, batch, steps }: ComparisonContext,
  source: number,
  operand: SourceValue,
) {
  let context = contexts.get(source)
  if (context === undefined) {
    const setup = batch ? [] : steps.slice(0, source - 1).filter((step) => step.action !== 'assert')
    context = digest(JSON.stringify([operand.source.session ?? 'primary', setup]))
    contexts.set(source, context)
  }
  return context
}

function isBodyRequest(request: ExperimentStep | undefined): request is ExperimentStep {
  return request?.action === 'api' && !request.resolveRefs && Object.hasOwn(request, 'body')
}

/** Only compare successful, self-contained requests sharing the same preparation. */
export function recordRequest(
  session: ComparisonContext,
  checked: OperationAudit,
  ref: StepRef,
  assertion: { step: ExperimentStep; failed: boolean; match: MatchedAssertion },
) {
  const request = session.steps[ref.step - 1]
  if (!isBodyRequest(request)) return
  checked.shapes.add(digest(JSON.stringify(shape(request.body))))
  const {
    step,
    failed,
    match: { sources },
  } = assertion
  const operand = sources.find((item) => item?.source.step === ref.step)
  const value = operand?.value
  if (typeof value === 'boolean') checked.booleanResults.add(value)
  if (
    operand?.path[0] !== 'body' ||
    step.operator !== 'equals' ||
    sources[1] ||
    !simpleRequest(request, operand)
  )
    return
  const context = setupKey(session, ref.step, operand)
  const passed = !failed && isDeepStrictEqual(value, step.expected)
  const observation = { request, path: operand.path, ref, passed, context }
  addObservation(checked.groups, observation)
  recordComparison(checked.models, { ...observation, value })
}
