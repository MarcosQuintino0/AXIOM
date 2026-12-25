import { globSync, readFileSync } from 'node:fs'

import ts from 'typescript'

import { isRecord } from '../../src/contracts/record.js'
import { requireThat as check } from '../../src/core/shared/assertions.js'
import { dependencies } from '../architecture.js'

const reviewed = new Set(
  [
    'api-discovery',
    'api-metrics',
    'api-workflow',
    'automation-decision-readback',
    'automation-decision',
    'automation-deferred-readback',
    'automation-follow-up',
    'automation-late-measurement',
    'automation-references',
    'automation-review',
    'hybrid-search',
    'interaction-gaps',
    'product-map-engine',
    'product-map-inventory',
    'scenarios',
    'skill-task-contract',
  ].map((name) => 'tests/unit/' + name + '.test.ts'),
)

/** Validate the exceptions: each one needs a path and a reason to run alone. */
export function exclusiveFiles(value: unknown) {
  check(Array.isArray(value) && value.length > 0, 'Missing list of exclusive files')
  const paths = new Set<string>()
  for (const row of value) {
    check(isRecord(row) && typeof row.motivo === 'string' && row.motivo.length >= 20, 'No reason')
    const item = row.arquivo
    check(
      typeof item === 'string' &&
        /^tests\/(unit|contracts|integration|browser)\/[a-z0-9-]+\.test\.ts$/.test(item) &&
        !paths.has(item),
      'Invalid or duplicate suite path',
    )
    paths.add(item)
  }
  return paths
}

const exclusive = exclusiveFiles(
  JSON.parse(readFileSync(new URL('../../quality/serial-files.json', import.meta.url), 'utf8')),
)

/** A test file shares the machine unless the versioned list says why it cannot. */
export function suiteLanes(files: string[]) {
  return partition(files, new Set(files.filter((file) => !exclusive.has(file))))
}

/** The fixed pilot remains the only group considered for impact selection. */
export function lanes(files: string[]) {
  return partition(files, reviewed)
}

function partition(files: string[], allowed: Set<string>) {
  check(files.length && new Set(files).size === files.length, 'Missing or repeated file')
  const parallel = files.filter((file) => allowed.has(file))
  const serial = files.filter((file) => !allowed.has(file))
  return { parallel, serial }
}

/** Require an explicit review when the fixed pilot changes. */
export function inventory(sample: boolean) {
  const all = globSync('tests/**/*.test.ts')
    .map((file) => file.replaceAll('\\', '/'))
    .sort()
  const { parallel } = lanes(all)
  check(!sample || parallel.length === reviewed.size, 'Incomplete pilot')
  return sample ? parallel : all
}

function reaches(
  file: string,
  changes: Set<string>,
  graph: Map<string, string[]>,
  seen: Set<string>,
): boolean {
  if (changes.has(file)) return true
  if (seen.has(file)) return false
  seen.add(file)
  const edges = graph.get(file)
  check(edges, 'Unknown dependency: ' + file)
  return edges.some((edge) => reaches(edge, changes, graph, seen))
}

function mapped(file: string, selected: string[], graph: Map<string, string[]>) {
  if (selected.includes(file)) return true
  return selected.some((test) => {
    if (test.startsWith('tests/') && !reviewed.has(test)) return false
    return reaches(test, new Set([file]), graph, new Set())
  })
}

/** Fail closed on ambiguous changes. This plan never authorizes skipping CI. */
export function impact(files: string[], changes: string[], graph: Map<string, string[]>) {
  const full = (reason: string) => ({
    full: true,
    reason,
    selected: files,
    omitted: [],
  })
  const touched = new Set(changes)
  if (
    !changes.length ||
    changes.some((file) => !/^src\/modules\/[\w/-]+\.ts$/.test(file) && !files.includes(file))
  )
    return full('unknown or shared input')
  try {
    const selected = files.filter(
      (file) =>
        (file.startsWith('tests/') && !reviewed.has(file)) ||
        reaches(file, touched, graph, new Set()),
    )
    if (!selected.length || changes.some((file) => !mapped(file, selected, graph)))
      return full('unmapped change')
    return {
      full: selected.length === files.length,
      reason: 'serial lane, static imports or changed test',
      selected,
      omitted: files.filter((file) => !selected.includes(file)),
    }
  } catch {
    return full('incomplete graph')
  }
}

/** Reuse architecture resolution. Treat computed imports as uncertain. */
export function graphFor(paths: string[]) {
  const graph = new Map<string, string[]>()
  for (const path of paths) {
    const text = readFileSync(path, 'utf8')
    if (/\b(?:import|require)\s*\(/.test(text)) continue
    const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true)
    graph.set(
      path,
      dependencies(source).map((edge) => edge.target),
    )
  }
  return graph
}
