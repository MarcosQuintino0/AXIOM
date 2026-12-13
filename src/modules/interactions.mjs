const maxRows = 64
const maxBodyLength = 4096
const maxLeaves = 48
const isObject = value => value !== null && typeof value === 'object'

function containerCode(children, array, property) {
  if (array) return '[' + [...children.values()].map(child => child[property]).join(',') + ']'
  return '{' + [...children.keys()].sort().map(key =>
    JSON.stringify(key) + ':' + children.get(key)[property]).join(',') + '}'
}

function readBody(input) {
  const serialized = JSON.stringify(input)
  if (!serialized || serialized.length > maxBodyLength) return
  const value = JSON.parse(serialized)
  if (!isObject(value)) return

  let leaves = 0
  function describe(value, depth) {
    if (depth > 8) return
    if (!isObject(value)) {
      if (++leaves > maxLeaves) return
      return { code: JSON.stringify(value), layout: 'null', leaves: 1 }
    }
    const precedingLeaves = leaves
    const array = Array.isArray(value)
    const children = new Map()
    for (const key of Object.keys(value)) {
      const node = describe(value[key], depth + 1)
      if (!node) return
      children.set(key, node)
    }
    return {
      children, array, leaves: leaves - precedingLeaves,
      code: containerCode(children, array, 'code'), layout: containerCode(children, array, 'layout'),
    }
  }
  return describe(value, 0)
}

function observationKey(request, path, context) {
  const { url, method = 'GET', format = 'json', query, pathSegments, headers, resolveRefs } = request
  // Dynamic addresses need an observed, resolved request before they can be compared.
  if (resolveRefs || query !== undefined && (!isObject(query) || Array.isArray(query) ||
    Object.values(query).some(value => !['string', 'boolean'].includes(typeof value) && !Number.isFinite(value)))) return
  if (pathSegments !== undefined && (!Array.isArray(pathSegments) || pathSegments.some(value =>
    typeof value !== 'string' && !Number.isSafeInteger(value)))) return
  return JSON.stringify([url, method, format, query, pathSegments, headers, path.map(String), context])
}

export function addObservation(groups, request, path, ref, passed, context) {
  const key = observationKey(request, path, context)
  if (key === undefined) return
  const body = readBody(request.body)
  if (!body) return
  if (!groups.has(key)) groups.set(key, { layouts: new Map(), all: new Map() })
  const group = groups.get(key)
  if (!group.layouts.has(body.layout)) group.layouts.set(body.layout, new Map())
  const layout = group.layouts.get(body.layout)
  if (layout.size > maxRows || layout.get(body.code)?.passed === false) return

  const row = { body, ref: { run: ref.run, step: ref.step }, passed }
  layout.set(body.code, row)
  if (group.all?.size === maxRows && !group.all.has(body.code)) group.all = undefined
  group.all?.set(body.code, row)
}

function isolatedChange(base, variant) {
  let change
  function record(path, before, after) {
    if (change) return false
    change = { path, replacement: after, leafDelta: (after?.leaves ?? 0) - (before?.leaves ?? 0) }
    return true
  }
  function compare(before, after, path) {
    if (before?.code === after?.code) return true
    if (!before || !after) return record(path, before, after)
    if (!before.children || !after.children) return before.children === after.children && record(path, before, after)
    if (before.array !== after.array || before.array && before.children.size !== after.children.size) return false

    const keys = new Set([...before.children.keys(), ...after.children.keys()])
    for (const key of keys) {
      if (!compare(before.children.get(key), after.children.get(key), [...path, key])) return false
    }
    return true
  }
  return compare(base, variant, []) ? change : undefined
}

function codeWithChange(node, change, depth = 0) {
  if (depth === change.path.length) return change.replacement?.code
  const children = new Map(node.children)
  const key = change.path[depth]
  const code = codeWithChange(children.get(key), change, depth + 1)
  if (code === undefined) children.delete(key)
  else children.set(key, { code })
  return containerCode(children, node.array, 'code')
}

function missingCombination(rows, acrossLayouts = false) {
  if (!rows || rows.size < 3 || rows.size > maxRows) return
  const passed = [...rows.values()].filter(row => row.passed === true)
  for (const base of passed) {
    const isolated = []
    for (const row of passed) {
      const change = isolatedChange(base.body, row.body)
      if (!change) continue
      for (const other of isolated) {
        if (acrossLayouts && base.body.layout === row.body.layout && base.body.layout === other.row.body.layout) continue
        // One field can contain another. Their changes only combine if the paths diverge.
        if (!change.path.some((key, index) => index < other.path.length && key !== other.path[index])) continue
        if (other.row.body.leaves + change.leafDelta > maxLeaves) continue
        const combined = codeWithChange(other.row.body, change)
        if (combined.length <= maxBodyLength && !rows.has(combined)) return {
          base: base.ref, variants: [other.row.ref, row.ref],
          action: 'Duas variações isoladas passaram. Se forem compatíveis e sem efeitos colaterais, teste as duas juntas com uma expectativa independente.',
        }
      }
      isolated.push({ row, path: change.path })
    }
  }
}

// Suggest a reference to a missing combination without constructing a test or its oracle.
export function interaction(groups) {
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
}
