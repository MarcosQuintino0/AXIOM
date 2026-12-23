import assert from 'node:assert/strict'

import { gapQueue } from '../../src/modules/automation/maintenance/map/gaps.js'
import type {
  ApiMap,
  CellStatus,
  OperationNode,
  RequirementNode,
} from '../../src/modules/automation/maintenance/map/model.js'

export type State = keyof ApiMap['summary']['proofs']

export const requirementsOf = (node: OperationNode): RequirementNode[] =>
  node.rules.flatMap((rule) =>
    rule.cases.flatMap((entry) => entry.steps.flatMap((group) => group.requirements)),
  )

/** Copy of the fixture operation with one requirement per given proof state. */
export function variant(
  base: ApiMap,
  anchor: string,
  endpoint: string | null,
  states: State[] = ['proven'],
  statuses: CellStatus[] = [],
): OperationNode {
  const source = base.operations[0]
  assert.ok(source)
  const node = structuredClone(source)
  Object.assign(node, { anchor, endpoint, ids: [anchor], families: [], official: [] })
  const step = node.rules[0]?.cases[0]?.steps[0]
  const template = step?.requirements[0]
  assert.ok(step && template)
  step.requirements = states.map((state, position) => {
    const item = structuredClone(template)
    item.requirement.id = `${anchor}-${position}`
    item.proof.state = state
    return item
  })
  return withCells(node, statuses)
}

export function cells(node: OperationNode, statuses: Partial<Record<CellStatus, number>>) {
  const list = Object.entries(statuses).flatMap(([status, total]) =>
    Array.from({ length: total }, () => status as CellStatus),
  )
  return withCells(node, list)
}

function withCells(node: OperationNode, list: CellStatus[]) {
  node.families = list.map((status, position) => ({
    family: `familia-${position}`,
    status,
    reason: null,
    contested: false,
    requirements: [],
  }))
  return node
}

/** Replace the operations and keep the totals, families and gaps coherent with them. */
export function withOperations(base: ApiMap, operations: OperationNode[], firstLabel?: string) {
  const map = structuredClone(base)
  map.operations = operations
  const all = operations.flatMap(requirementsOf)
  const proofs = { proven: 0, failed: 0, missing: 0, doubtful: 0, 'not-executed': 0 }
  for (const { proof } of all) proofs[proof.state] += 1
  const used = new Set(operations.flatMap((node) => node.families.map(({ family }) => family)))
  map.families = [...used].map((id) => ({
    id,
    label: id === 'familia-0' && firstLabel ? firstLabel : 'Tipo ' + id,
  }))
  Object.assign(map.summary, {
    operations: operations.length,
    requirements: all.length,
    proofs,
    familyGaps: operations.flatMap(({ families }) => families).filter((c) => c.status === 'gap')
      .length,
  })
  map.gaps = gapQueue(operations, map.families, () => true)
  map.findings = []
  map.status = map.gaps.length ? 'review' : 'complete'
  return map
}
