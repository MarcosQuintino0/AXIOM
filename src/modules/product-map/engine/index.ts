import type {
  Layer,
  MapArea,
  MapCounts,
  MapLayer,
  MapRow,
  ProductInput,
  ProductReport,
} from '../../../contracts/product-map.js'
import { createEvaluationContext } from './attempts.js'
import { compareText } from './delivery.js'
import { assessCriterion, hasApprovedAuthority } from './verification.js'

function counts(rows: readonly MapRow[]): MapCounts {
  let eligible = 0
  let covered = 0
  let approved = 0
  let verified = 0
  let failures = 0
  let unstable = 0
  for (const row of rows) {
    eligible += Number(row.eligible)
    covered += Number(row.covered)
    approved += Number(hasApprovedAuthority(row))
    const { execution } = row
    if (execution === 'failed') failures++
    if (execution === 'unstable') unstable++
    if (['passed', 'failed', 'unstable'].includes(execution)) verified++
  }
  return {
    eligible,
    covered,
    percent: eligible === 0 ? null : (covered / eligible) * 100,
    pending: rows.length - approved,
    approved,
    verified,
    failures,
    unstable,
  }
}

function groupAreas(rows: readonly MapRow[]): MapArea[] {
  const groups = new Map<string, Pick<MapArea, 'name' | 'operation' | 'rows'>>()
  for (const row of rows) {
    const key = JSON.stringify([row.area, row.operation])
    const group = groups.get(key)
    if (group) {
      group.rows.push(row)
    } else {
      groups.set(key, {
        name: row.area,
        ...(row.operation === undefined ? {} : { operation: row.operation }),
        rows: [row],
      })
    }
  }
  return [...groups.values()]
    .sort(
      (first, second) =>
        compareText(first.name, second.name) ||
        compareText(first.operation ?? '', second.operation ?? ''),
    )
    .map((area) => ({ ...area, ...counts(area.rows) }))
}

function groupLayer(layer: Layer, rows: readonly MapRow[]): MapLayer {
  const modules = [...Map.groupBy(rows, (row) => row.module)]
    .sort(([first], [second]) => compareText(first, second))
    .map(([name, entries]) => ({ name, ...counts(entries), areas: groupAreas(entries) }))
  return { layer, ...counts(rows), modules }
}

/** Calculate coverage from a validated delivery without reading external sources or executing tests. */
export function buildProductReport(input: ProductInput): ProductReport {
  const bindings = Map.groupBy(input.bindings, (binding) => binding.criterion)
  const context = createEvaluationContext(input.delivery, input.observations)
  const rows = input.criteria
    .toSorted((first, second) => compareText(first.id, second.id))
    .map((criterion) => assessCriterion(criterion, bindings.get(criterion.id) ?? [], context))
  const layers = Map.groupBy(rows, (row) => row.layer)
  return {
    schema: 1,
    delivery: context.delivery,
    frontend: groupLayer('frontend', layers.get('frontend') ?? []),
    backend: groupLayer('backend', layers.get('backend') ?? []),
  }
}
