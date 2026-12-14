import { type ExperimentStep, isRecord } from '../contracts/planning.js'
import { digest } from '../core/shared/hash.js'

const referenceFields = new Set(['ref', 'path', 'column', 'aggregate'])
const isReference = (value: unknown): value is Record<string, unknown> & { ref: string } =>
  isRecord(value) &&
  typeof value.ref === 'string' &&
  Object.hasOwn(value, 'ref') &&
  Object.keys(value).every((field) => referenceFields.has(field))

/** Normalize labels for comparison while preserving their displayed spelling. */
export const conditionKey = (value: string) =>
  value.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim()

function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sorted)
  if (!isRecord(value)) return value
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((field) => [field, sorted(value[field])]),
  )
}

/** Hash a value with stable object-key ordering. */
export const canonicalDigest = (value: unknown) => digest(JSON.stringify(sorted(value)))

function canonicalReference(value: unknown, captures: Map<string, number>): unknown {
  if (!isReference(value) || !captures.has(value.ref)) return value
  const { path, ...fields } = value
  const normalizedPath = Array.isArray(path) ? path.map(String) : path
  return {
    ...fields,
    ref: captures.get(value.ref),
    ...((Array.isArray(normalizedPath) || typeof normalizedPath === 'string') &&
    normalizedPath.length
      ? { path: normalizedPath }
      : {}),
  }
}

function canonicalBody(value: unknown, captures: Map<string, number>): unknown {
  if (isReference(value)) return canonicalReference(value, captures)
  if (Array.isArray(value)) return value.map((item) => canonicalBody(item, captures))
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, canonicalBody(item, captures)]),
  )
}

function apiStep(step: ExperimentStep, captures: Map<string, number>) {
  const { action, url, method, format, body, pathSegments, query, resolveRefs } = step
  const segments = Array.isArray(pathSegments)
    ? pathSegments.map((value) => canonicalReference(value, captures))
    : pathSegments
  const parameters =
    query && typeof query === 'object' && !Array.isArray(query)
      ? Object.fromEntries(
          Object.entries(query).map(([key, value]) => [key, canonicalReference(value, captures)]),
        )
      : query
  return {
    action,
    url,
    method: method ?? 'GET',
    format: format ?? 'json',
    pathSegments: segments,
    ...(parameters && Object.keys(parameters).length ? { query: parameters } : {}),
    ...(Object.hasOwn(step, 'body') &&
      (resolveRefs ? { resolveRefs, body: canonicalBody(body, captures) } : { body })),
  }
}

function setupStep({ saveAs: _saveAs, ...step }: ExperimentStep, captures: Map<string, number>) {
  switch (step.action) {
    case 'api':
      return apiStep(step, captures)
    case 'check':
      return { ...step, checked: step.checked ?? true }
    case 'download':
      return { ...step, format: step.format ?? 'csv' }
    case 'text':
      return { ...step, all: Boolean(step.all) }
    case 'wait':
      if (Object.hasOwn(step, 'changedFrom'))
        return { ...step, changedFrom: canonicalReference(step.changedFrom, captures) }
      return step.target === undefined ? step : { ...step, state: step.state ?? 'visible' }
    default:
      return step
  }
}

function lastRelevantCapture(prior: ExperimentStep[], assertion: ExperimentStep | undefined) {
  const live =
    isRecord(assertion?.actual) &&
    assertion.actual.target &&
    Object.keys(assertion.actual).every((field) => ['target', 'property'].includes(field))
  // A later action does not change the value of an observation already captured.
  const refs = [assertion?.actual, assertion?.expected]
    .filter(isReference)
    .map((value) => value.ref)
  return live || !refs.length
    ? -1
    : prior.findLastIndex((step) => step?.saveAs !== undefined && refs.includes(step.saveAs))
}

/** Hash the preparation that can affect a selected assertion. */
export function scenarioSignature(steps: readonly ExperimentStep[], index: number) {
  const assertion = steps[index - 1]
  const prior = steps.slice(0, index - 1)
  const lastCapture = lastRelevantCapture(prior, assertion)
  const captures = new Map<string, number>()
  const setup = []
  for (const step of prior.slice(0, lastCapture < 0 ? prior.length : lastCapture + 1)) {
    if (!step || step.action === 'assert') continue
    setup.push(setupStep(step, captures))
    if (step.saveAs) captures.set(step.saveAs, setup.length)
  }
  return canonicalDigest(setup)
}
