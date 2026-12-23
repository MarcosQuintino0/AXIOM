import type { Delivery } from '../../../../contracts/product-map.js'
import { isRecord } from '../../../../contracts/record.js'
import { requireThat as check } from '../../../../core/shared/assertions.js'
import { digest } from '../../../../core/shared/hash.js'
import { sameDelivery } from '../../../product-map/engine/delivery.js'
import { readMapJson } from '../../../product-map/files.js'
import {
  choice,
  entries,
  fields,
  label,
  parseDelivery,
  runLabel,
} from '../../../product-map/validation.js'
import { strictJson } from '../../json.js'
import { parsePlan } from '../../planned-scope.js'
import type { CaseState, Workflow } from './model.js'

type Planned = ReturnType<typeof parsePlan>['planned'][number]

/** Name the absent runs before the shared plan parser reports them generically. */
function requireRuns(manifest: unknown) {
  if (!isRecord(manifest) || !Array.isArray(manifest.planned)) return
  manifest.planned.forEach((item: unknown, index) => {
    check(
      !isRecord(item) || (Array.isArray(item.runs) && item.runs.length > 0),
      'Planned entry ' + (index + 1) + ' lacks runs',
    )
  })
}

/** Every planned criterion must be cited by the journal, at the same revision. */
function requireCitedCriteria(state: Workflow, planned: Planned[]) {
  const cited = [...state.cases.values()].flatMap(({ scenario }) => scenario.criterion ?? [])
  for (const item of planned) {
    const matches = cited.filter(({ id }) => id === item.id)
    check(matches.length, 'Planned criterion ' + item.id + ' is not cited by any journal case')
    const other = matches.find(({ revision }) => revision !== item.revision)
    check(
      !other,
      'Criterion ' +
        item.id +
        ' revision differs: plan ' +
        item.revision +
        ', journal ' +
        other?.revision,
    )
  }
}

function plannedFor(planned: Planned[], { scenario }: CaseState) {
  check(scenario.criterion, 'Case ' + scenario.id + ' lacks a criterion')
  const { id } = scenario.criterion
  const item = planned.find((entry) => entry.id === id)
  check(item, 'Criterion ' + id + ' of case ' + scenario.id + ' is absent from the plan')
  return item
}

/** The fields an author needs. Absent ones are named instead of filled in. */
function linkedFields({ layer, proof, dataMode, runs }: Planned) {
  const absent = [...(proof ? [] : ['proof']), ...(dataMode ? [] : ['dataMode'])]
  return {
    layer,
    ...(proof && { proof }),
    ...(dataMode && { dataMode }),
    runs: [...runs].flatMap((run) => run ?? []),
    ...(absent.length && { absent }),
  }
}

function previousCase(value: unknown) {
  check(isRecord(value), 'Expected a previous brief case')
  const criterion = fields(value.criterion, 'id revision')
  return {
    id: label(value.id),
    revision: value.revision,
    expected: value.expected,
    condition: value.condition,
    rule: isRecord(value.rule) ? value.rule.revision : undefined,
    criterion: { id: label(criterion.id), revision: label(criterion.revision) },
    layer: value.layer === undefined ? undefined : choice(value.layer, ['frontend', 'backend']),
    proof: value.proof === undefined ? undefined : label(value.proof),
    dataMode: value.dataMode === undefined ? undefined : choice(value.dataMode, ['read', 'write']),
    runs: value.runs === undefined ? undefined : entries(value.runs, runLabel),
  }
}

function parsePrevious(value: unknown) {
  const raw = fields(
    value,
    'schemaVersion missionId objective environment delivery coveragePlan plan cases pending',
  )
  check(raw.schemaVersion === 1, 'Expected a previous brief with schemaVersion 1')
  return {
    missionId: label(raw.missionId),
    delivery: raw.delivery === undefined ? undefined : parseDelivery(raw.delivery),
    cases: entries(raw.cases, previousCase),
  }
}

type Previous = ReturnType<typeof parsePrevious>
type Current = ReturnType<typeof linkedFields> & {
  id: string
  revision: number
  expected: string | undefined
  condition: string
  rule: { revision: string | undefined }
  criterion: { id: string; revision: string } | undefined
  correction?: unknown
}

function sameRuns(before: string[] | undefined, after: string[]) {
  return before?.length === after.length && after.every((run) => before.includes(run))
}

function differences(before: Previous['cases'][number], after: Current) {
  const checks: [string, boolean][] = [
    ['case_revision', before.revision === after.revision],
    ['criterion_id', before.criterion.id === after.criterion?.id],
    ['criterion_revision', before.criterion.revision === after.criterion?.revision],
    ['rule_revision', before.rule === after.rule.revision],
    ['condition', before.condition === after.condition],
    ['expected', before.expected === after.expected],
    ['layer', before.layer === after.layer],
    ['proof', after.proof !== undefined && before.proof === after.proof],
    ['dataMode', after.dataMode !== undefined && before.dataMode === after.dataMode],
    ['runs', sameRuns(before.runs, after.runs)],
    ['open_correction', !after.correction],
  ]
  return checks.flatMap(([name, matches]) => (matches ? [] : [name]))
}

/** Reuse needs every identity to match; anything unknown means rework. */
function reuseOf(previous: Previous, missionId: string, delivery: Delivery, current: Current) {
  const before = previous.cases.find(({ id }) => id === current.id)
  const reasons = [
    ...(previous.missionId === missionId ? [] : ['mission']),
    ...(previous.delivery && sameDelivery(previous.delivery, delivery) ? [] : ['delivery']),
    ...(before ? differences(before, current) : ['case_absent']),
  ]
  return reasons.length
    ? { status: 'rework' as const, reasons }
    : { status: 'reusable' as const, reasons }
}

/**
 * Load the coverage plan already used by the delivery gate and, optionally, an earlier brief.
 * Divergence from the journal stops the brief; absent proof or dataMode is reported per case.
 */
export async function loadBriefPlan(
  root: string,
  state: Workflow,
  files: { plan: string; previous: string | undefined },
) {
  let sha256 = ''
  const manifest = await readMapJson(root, files.plan, (text) => {
    sha256 = digest(text)
    return strictJson(text)
  })
  requireRuns(manifest)
  const { delivery, planned } = parsePlan(manifest)
  check(
    delivery.environment === state.mission.environment,
    'Plan delivery environment differs from the mission environment',
  )
  requireCitedCriteria(state, planned)
  const previous = files.previous
    ? parsePrevious(await readMapJson(root, files.previous, strictJson))
    : undefined
  return {
    delivery,
    coveragePlan: { file: files.plan, sha256 },
    link<T extends Omit<Current, keyof ReturnType<typeof linkedFields>>>(
      item: CaseState,
      brief: T,
    ) {
      const linked = { ...brief, ...linkedFields(plannedFor(planned, item)) }
      if (!previous) return linked
      return { ...linked, reuse: reuseOf(previous, state.mission.id, delivery, linked) }
    },
  }
}
