import type { CellStatus, OperationNode } from './model.js'

/** Reading order of the matrix states: what asks for work comes first. */
export const CELLS: CellStatus[] = [
  'failed',
  'doubtful',
  'gap',
  'recommended',
  'declared',
  'not-assessed',
  'proven',
  'not-applicable',
]

/** Operations that share the first meaningful part of the route. */
export interface ModuleGroup {
  anchor: string
  name: string
  nodes: OperationNode[]
}

/** Prefixes, versions and parameters do not name a resource, and a free name has no route. */
function resourceOf({ endpoint }: OperationNode) {
  if (!endpoint) return 'Sem caminho declarado'
  const path = /^[A-Z]+\s+\/(.*)$/u.exec(endpoint)?.[1]
  if (path === undefined) return 'Nome livre'
  return path.split('/').find((part) => part && !/^(?:api|v\d+|[:{].*)$/iu.test(part)) ?? '/'
}

/** Group every operation once, in map order, with an anchor for the operations section. */
export function modulesOf(operations: OperationNode[]): ModuleGroup[] {
  return [...Map.groupBy(operations, resourceOf)].map(([name, nodes], position) => ({
    anchor: `modulo-${position + 1}`,
    name,
    nodes,
  }))
}

/** Real matrix states of the operations, without the states that do not occur. */
export function cellTotals(nodes: OperationNode[]): { status: CellStatus; total: number }[] {
  const cells = nodes.flatMap(({ families }) => families)
  return CELLS.map((status) => ({
    status,
    total: cells.filter((cell) => cell.status === status).length,
  })).filter(({ total }) => total)
}
