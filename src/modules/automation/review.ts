import type { Delivery, MapAttempt, MapRow, ProductInput } from '../../contracts/product-map.js'
import { requireThat as check } from '../../core/shared/assertions.js'
import { sameDelivery } from '../product-map/engine/delivery.js'
import { buildProductReport } from '../product-map/engine/index.js'
import { hasApprovedAuthority } from '../product-map/engine/verification.js'
import { relativeSource } from '../product-map/files.js'
import {
  choice,
  entries,
  fields,
  label,
  parseCatalog,
  parseDelivery,
  runLabel,
  unique,
} from '../product-map/validation.js'

/** Identify journeys that require a verified cleanup, leaving older plans unclassified. */
export function dataMode(value: unknown) {
  return value === undefined ? undefined : choice(value, ['read', 'write'])
}

/** Validate the fixed gate scope and its optional QA review reference. */
export function parseScope(value: unknown) {
  const raw = fields(value, 'delivery required review controlToken')
  const required = entries(raw.required, (item) => {
    const row = fields(item, 'id revision layer binding testRevision runs dataMode')
    const runs = entries(row.runs, runLabel)
    check(runs.length && new Set(runs).size === runs.length, 'Expected unique planned runs')
    return {
      id: label(row.id),
      revision: label(row.revision),
      layer: choice(row.layer, ['frontend', 'backend']),
      binding: label(row.binding),
      testRevision: label(row.testRevision),
      dataMode: dataMode(row.dataMode),
      runs,
    }
  })
  check(required.length > 0, 'A delivery requires at least one planned criterion')
  unique(required, 'required criterion')
  const review = raw.review === undefined ? undefined : relativeSource(raw.review)
  const controlToken = raw.controlToken === undefined ? undefined : label(raw.controlToken)
  if (controlToken !== undefined)
    check(
      review && /^qa1-[0-9a-f]{64}$/.test(controlToken),
      'Expected controlToken from automation identity and a review path',
    )
  return { delivery: parseDelivery(raw.delivery), required, review, controlToken }
}

type Requirement = ReturnType<typeof parseScope>['required'][number]

function rows(input: ProductInput) {
  const report = buildProductReport(input)
  return [report.frontend, report.backend].flatMap((layer) =>
    layer.modules.flatMap((module) => module.areas.flatMap((area) => area.rows)),
  )
}

function catalog(value: unknown) {
  return parseCatalog(fields(value, 'schema delivery criteria bindings observations'))
}

function deliveryMismatches(actual: Delivery, planned: Delivery) {
  const identity = ['organization', 'product', 'version', 'environment', 'profile'] as const
  const components = new Set([
    ...Object.keys(actual.components),
    ...Object.keys(planned.components),
  ])
  return [
    ...identity.filter((key) => actual[key] !== planned[key]),
    ...[...components]
      .filter((key) => actual.components[key] !== planned.components[key])
      .map((key) => 'components.' + key),
  ].sort()
}

function missingRunDeliveryFields(
  attempts: MapAttempt[],
  missingRuns: string[],
  revision: string,
  planned: Delivery,
) {
  if (!missingRuns.length) return []
  const missing = new Set(missingRuns)
  const candidates = attempts.filter((attempt) => missing.has(attempt.run))
  const historical = new Set(candidates.map((attempt) => attempt.delivery))
  const fields = new Set(
    [...historical].flatMap((delivery) => deliveryMismatches(delivery, planned)),
  )
  if (candidates.some((attempt) => attempt.testRevision !== revision)) fields.add('testRevision')
  return [...fields].sort()
}

function compareRuns(current: MapAttempt[], planned: string[]) {
  const observed = new Set(current.map(({ run }) => run))
  const expected = new Set(planned)
  return {
    missingRuns: planned.filter((run) => !observed.has(run)),
    extraRuns: [...observed].filter((run) => !expected.has(run)),
  }
}

function status(
  execution: MapRow['execution'],
  current: MapAttempt[],
  scope: Requirement,
  hasExtraRuns: boolean,
) {
  if (execution === 'failed' || execution === 'unstable') return execution
  if (current.some((attempt) => attempt.testRevision !== scope.testRevision))
    return 'revision-mismatch'
  if (current.length !== scope.runs.length || hasExtraRuns) return 'run-mismatch'
  if (current.some((item) => item.execution !== 'passed')) return 'incomplete'
  return 'passed'
}

function unreviewedReason(row: MapRow) {
  if (row.authority !== 'approved') return `authority-${row.authority}` as const
  return hasApprovedAuthority(row) ? 'binding-not-credited' : 'missing-criterion-reviewer'
}

function attemptIssueReason(attempt: MapAttempt, revision: string) {
  if (!attempt.checked) return 'comparison-not-checked'
  if (attempt.outcome === 'failed') return 'comparison-failed'
  if (attempt.outcome === 'inconclusive') return 'inconclusive-outcome'
  if (attempt.testRevision !== revision) return 'test-revision-mismatch'
  return undefined
}

function assessRequirement(row: MapRow | undefined, scope: Requirement, delivery: Delivery) {
  const result = { id: scope.id, binding: scope.binding }
  if (!row || row.revision !== scope.revision || row.layer !== scope.layer)
    return { ...result, status: 'criterion-mismatch' as const }
  const test = row.tests.find((item) => item.id === scope.binding)
  if (!test?.credited)
    return { ...result, status: 'unreviewed' as const, reason: unreviewedReason(row) }
  const current = test.attempts.filter((attempt) => attempt.execution !== 'historical')
  const { missingRuns, extraRuns } = compareRuns(current, scope.runs)
  const differences = missingRunDeliveryFields(
    test.attempts,
    missingRuns,
    scope.testRevision,
    delivery,
  )
  const attemptIssues = current.flatMap((attempt) => {
    const reason = attemptIssueReason(attempt, scope.testRevision)
    return reason ? [{ run: attempt.run, reason }] : []
  })
  return {
    ...result,
    status: status(row.execution, current, scope, extraRuns.length > 0),
    ...(missingRuns.length > 0 && { missingRuns }),
    ...(extraRuns.length > 0 && { extraRuns }),
    ...(attemptIssues.length > 0 && { attemptIssues }),
    ...(differences.length > 0 && { deliveryMismatches: differences }),
  }
}

/** Compare a separately fixed release scope against actual, reviewed terminal comparisons. */
export function assessDelivery(value: unknown, manifest: unknown) {
  const input = catalog(value)
  const plan = parseScope(manifest)
  if (!sameDelivery(input.delivery, plan.delivery)) {
    const differences = deliveryMismatches(input.delivery, plan.delivery)
    throw new Error('Unexpected delivery for this gate (' + differences.join(', ') + ')')
  }
  check(input.observations.length === rawObservationCount(value), 'Repeated run identity')
  const all = rows(input)
  const byId = new Map(all.map((row) => [row.id, row]))
  const results = plan.required.map((item) =>
    assessRequirement(byId.get(item.id), item, plan.delivery),
  )
  const ids = new Set(results.map((item) => item.id))
  const omitted = all
    .filter((item) => item.risk === 'high' && !ids.has(item.id))
    .map((item) => item.id)
  const passed = omitted.length === 0 && results.every((item) => item.status === 'passed')
  return { delivery: plan.delivery, passed, omitted, results }
}

function rawObservationCount(value: unknown) {
  const { observations } = fields(value, 'schema delivery criteria bindings observations')
  check(Array.isArray(observations), 'Expected a list of observations')
  return observations.length
}

/** Produce a documentation draft without promoting evidence or editing product files. */
export function documentAutomation(value: unknown) {
  const input = catalog(value)
  const sections = rows(input).map((row) => ({
    criterion: row.id,
    revision: row.revision,
    layer: row.layer,
    module: row.module,
    area: row.area,
    rule: row.expected,
    source: row.source,
    authority: row.authority,
    mode: row.mode,
    execution: row.execution,
    covered: row.covered,
    review: row.reasons,
    proofs: row.tests.map((test) => ({
      test: test.test,
      comparison: test.assertion,
      credited: test.credited,
      runs: test.runs,
    })),
  }))
  return { draft: true, delivery: input.delivery, sections }
}
