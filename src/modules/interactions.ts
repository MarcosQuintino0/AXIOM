import { type ExperimentStep, type PropertyPath } from '../contracts/planning.js'
import { requireThat as check } from '../core/shared/assertions.js'

interface BodyNode {
  code: string
  layout: string
  leaves: number
  children?: Map<string, BodyNode>
  array?: boolean
}
interface ObservationRef {
  run: string
  step: number
}
interface Row {
  body: BodyNode
  ref: ObservationRef
  passed: boolean
}
interface Group {
  layouts: Map<string, Map<string, Row>>
  all: Map<string, Row> | undefined
}
interface Change {
  path: string[]
  replacement: BodyNode | undefined
  leafDelta: number
}

/** Observations indexed by resolved request, setup and response field. */
export type InteractionGroups = Map<string, Group>

const maxRows = 64
const maxBodyLength = 4096
const maxLeaves = 48
const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object'

function containerCode(
  children: Map<string, Partial<Pick<BodyNode, 'code' | 'layout'>>>,
  array: boolean | undefined,
  property: 'code' | 'layout',
) {
  if (array) return '[' + [...children.values()].map((child) => child[property]).join(',') + ']'
  return (
    '{' +
    [...children.entries()]
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
      .map(([key, child]) => JSON.stringify(key) + ':' + child[property])
      .join(',') +
    '}'
  )
}

function readBody(input: unknown) {
  const serialized = JSON.stringify(input)
  if (!serialized || serialized.length > maxBodyLength) return
  const value: unknown = JSON.parse(serialized)
  if (!isObject(value)) return

  let leaves = 0
  function describe(value: unknown, depth: number): BodyNode | undefined {
    if (depth > 8) return
    if (!isObject(value)) {
      if (++leaves > maxLeaves) return
      return { code: JSON.stringify(value) ?? '', layout: 'null', leaves: 1 }
    }
    const precedingLeaves = leaves
    const array = Array.isArray(value)
    const children = new Map<string, BodyNode>()
    for (const key of Object.keys(value)) {
      const node = describe(value[key], depth + 1)
      if (!node) return
      children.set(key, node)
    }
    return {
      children,
      array,
      leaves: leaves - precedingLeaves,
      code: containerCode(children, array, 'code'),
      layout: containerCode(children, array, 'layout'),
    }
  }
  return describe(value, 0)
}

function observationKey(request: ExperimentStep, path: PropertyPath, context: string | undefined) {
  const {
    url,
    method = 'GET',
    format = 'json',
    query,
    pathSegments,
    headers,
    resolveRefs,
  } = request
  // Dynamic addresses need an observed, resolved request before they can be compared.
  if (
    resolveRefs ||
    (query !== undefined &&
      (!isObject(query) ||
        Array.isArray(query) ||
        Object.values(query).some(
          (value) => !['string', 'boolean'].includes(typeof value) && !Number.isFinite(value),
        )))
  )
    return
  if (
    pathSegments !== undefined &&
    (!Array.isArray(pathSegments) ||
      pathSegments.some((value) => typeof value !== 'string' && !Number.isSafeInteger(value)))
  )
    return
  return JSON.stringify([
    url,
    method,
    format,
    query,
    pathSegments,
    headers,
    path.map(String),
    context,
  ])
}

interface InteractionObservation {
  request: ExperimentStep
  path: PropertyPath
  ref: ObservationRef
  passed: boolean
  context?: string | undefined
}

/** Record a bounded request body for comparison with compatible observations. */
export function addObservation(
  groups: InteractionGroups,
  { request, path, ref, passed, context }: InteractionObservation,
) {
  const key = observationKey(request, path, context)
  if (key === undefined) return
  const body = readBody(request.body)
  if (!body) return
  const group = groups.get(key) ?? {
    layouts: new Map<string, Map<string, Row>>(),
    all: new Map<string, Row>(),
  }
  groups.set(key, group)
  const layout = group.layouts.get(body.layout) ?? new Map<string, Row>()
  group.layouts.set(body.layout, layout)
  if (layout.size > maxRows || layout.get(body.code)?.passed === false) return

  const row = { body, ref: { run: ref.run, step: ref.step }, passed }
  layout.set(body.code, row)
  if (group.all?.size === maxRows && !group.all.has(body.code)) group.all = undefined
  group.all?.set(body.code, row)
}

function compatibleContainers(before: BodyNode, after: BodyNode) {
  return (
    before.array === after.array &&
    (!before.array || before.children?.size === after.children?.size)
  )
}

function isolatedChange(base: BodyNode, variant: BodyNode) {
  let change: Change | undefined
  function record(path: string[], before: BodyNode | undefined, after: BodyNode | undefined) {
    if (change) return false
    change = { path, replacement: after, leafDelta: (after?.leaves ?? 0) - (before?.leaves ?? 0) }
    return true
  }
  function compare(
    before: BodyNode | undefined,
    after: BodyNode | undefined,
    path: string[],
  ): boolean {
    if (before?.code === after?.code) return true
    if (!before || !after) return record(path, before, after)
    if (!before.children || !after.children)
      return before.children === after.children && record(path, before, after)
    if (!compatibleContainers(before, after)) return false

    const keys = new Set([...before.children.keys(), ...after.children.keys()])
    for (const key of keys) {
      if (!compare(before.children.get(key), after.children.get(key), [...path, key])) return false
    }
    return true
  }
  return compare(base, variant, []) ? change : undefined
}

function codeWithChange(node: BodyNode | undefined, change: Change, depth = 0): string | undefined {
  if (depth === change.path.length) return change.replacement?.code
  const key = change.path[depth]
  check(node?.children && key !== undefined, 'Caminho de interação inválido')
  const children = new Map<string, Partial<Pick<BodyNode, 'code' | 'layout'>>>(node.children)
  const code = codeWithChange(node.children.get(key), change, depth + 1)
  if (code === undefined) children.delete(key)
  else children.set(key, { code })
  return containerCode(children, node.array, 'code')
}

interface IsolatedVariant {
  row: Row
  path: string[]
}

interface CombinationSearch {
  rows: Map<string, Row>
  acrossLayouts: boolean
  passed: Row[]
}

function combinesWith(other: IsolatedVariant, change: Change, rows: Map<string, Row>): boolean {
  // One field can contain another. Their changes only combine if the paths diverge.
  if (!change.path.some((key, index) => index < other.path.length && key !== other.path[index]))
    return false
  if (other.row.body.leaves + change.leafDelta > maxLeaves) return false
  const combined = codeWithChange(other.row.body, change)
  return combined !== undefined && combined.length <= maxBodyLength && !rows.has(combined)
}

function firstMissingVariant(base: Row, search: CombinationSearch) {
  const isolated: IsolatedVariant[] = []
  for (const row of search.passed) {
    const change = isolatedChange(base.body, row.body)
    if (!change) continue
    for (const other of isolated) {
      if (
        search.acrossLayouts &&
        base.body.layout === row.body.layout &&
        base.body.layout === other.row.body.layout
      )
        continue
      if (!combinesWith(other, change, search.rows)) continue
      return {
        base: base.ref,
        variants: [other.row.ref, row.ref],
        action:
          'Duas variações isoladas passaram. Se forem compatíveis e sem efeitos colaterais, teste as duas juntas com uma expectativa independente.',
      }
    }
    isolated.push({ row, path: change.path })
  }
  return undefined
}

function missingCombination(rows: Map<string, Row> | undefined, acrossLayouts = false) {
  if (!rows || rows.size < 3 || rows.size > maxRows) return
  const passed = [...rows.values()].filter((row) => row.passed === true)
  for (const base of passed) {
    const match = firstMissingVariant(base, { rows, acrossLayouts, passed })
    if (match) return match
  }
  return undefined
}

/** Suggest a missing combination by reference to observed requests. */
export function interaction(groups: InteractionGroups) {
  for (const { layouts, all } of groups.values()) {
    for (const rows of layouts.values()) {
      const suggestion = missingCombination(rows)
      if (suggestion) return suggestion
    }
    if (layouts.size > 1) {
      const suggestion = missingCombination(all, true)
      if (suggestion) return suggestion
    }
  }
  return undefined
}
