import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import ts from 'typescript'

import {
  type ArchitectureIssue,
  dependencies,
  type Dependency,
  inspectArchitecture,
} from '../architecture.js'
import { type Limits, LIMITS_FILE, parseLimits } from '../quality-budget.js'
import { git, readBase } from './base.js'
import { checkPolicy, layerRules, type Rule } from './policy.js'
import {
  advisories,
  type Advisory,
  type Coupling,
  type Priority,
  priorityFor,
  readCoverage,
  readReviews,
} from './priority.js'

export interface FileSummary {
  priority?: Priority
  path: string
  imports: Dependency[]
  consumers: string[]
  runtime: number
  changes: number
  debt: Record<string, number>
}

export interface DependencyMap {
  base?: string | null
  previousEdges?: number | null
  warnings?: string[]
  advisories?: Advisory[]
  policy?: { rules: Rule[]; changes: string[] }
  revision: string
  commits: number
  nodes: FileSummary[]
  issues: ArchitectureIssue[]
}

/** Count each path once per first-parent commit in the explicitly sampled window. */
export function summarizeActivity(log: string) {
  const sections = log.split(/^@commit [0-9a-f]+\r?$/m).slice(1)
  const counts = new Map<string, number>()
  for (const section of sections) {
    for (const file of new Set(section.trim().split(/\r?\n/))) {
      if (!file.startsWith('src/')) continue
      const path = file.slice(4)
      counts.set(path, (counts.get(path) ?? 0) + 1)
    }
  }
  return { commits: sections.length, counts }
}

function incomingEdges(sources: ReadonlyMap<string, Dependency[]>) {
  const incoming = new Map<string, Set<string>>()
  for (const [origin, edges] of sources) {
    for (const edge of edges) {
      if (edge.kind !== 'runtime') continue
      const consumers = incoming.get(edge.target) ?? new Set<string>()
      consumers.add(origin)
      incoming.set(edge.target, consumers)
    }
  }
  return incoming
}

/** Build both directions of the runtime map without double-counting type-only references. */
export function summarizeSources(
  sources: ReadonlyMap<string, Dependency[]>,
  counts: Map<string, number>,
  limits: Limits,
): FileSummary[] {
  const incoming = incomingEdges(sources)
  return Array.from(sources, ([path, imports]) => ({
    path,
    imports,
    consumers: [...(incoming.get(path) ?? [])],
    runtime: new Set(
      imports.filter((entry) => entry.kind === 'runtime').map((entry) => entry.target),
    ).size,
    debt: limits['src/' + path] ?? {},
    changes: counts.get(path) ?? 0,
  }))
}

function runtime(node: FileSummary | undefined) {
  return new Set(node?.imports.filter((item) => item.kind === 'runtime').map((item) => item.target))
}

/** Compare distinct runtime edges only, including replacements that do not change the count. */
export function couplingDelta(node: FileSummary, before: FileSummary | undefined): Coupling {
  const current = runtime(node)
  const prior = runtime(before)
  return {
    imports: current.size - prior.size,
    consumers: node.consumers.length - (before?.consumers.length ?? 0),
    added: [...current].filter((path) => !prior.has(path)),
    removed: [...prior].filter((path) => !current.has(path)),
  }
}

function baseNodes(root: string, revision: string | undefined) {
  const files = readBase(root, revision, ['src'])
  if (!files) return null
  const sources = new Map<string, Dependency[]>()
  for (const [path, text] of files) {
    if (!/\.(?:ts|mjs)$/.test(path)) continue
    const name = path.slice(4)
    sources.set(name, dependencies(ts.createSourceFile(name, text, ts.ScriptTarget.Latest)))
  }
  const nodes = summarizeSources(sources, new Map(), {})
  return new Map(nodes.map((node) => [node.path, node]))
}

function gitActivity(root: string) {
  return summarizeActivity(
    git(
      root,
      'log',
      '--first-parent',
      '-50',
      '--format=@commit %H',
      '--no-renames',
      '--name-only',
      '--',
      'src',
    ),
  )
}

/** Read source and versioned evidence locally, without executing any code from the base. */
export function collectMap(root: string, revision = process.env.QA_BASE_SHA): DependencyMap {
  const graph = inspectArchitecture(join(root, 'src'))
  const limits = parseLimits(readFileSync(join(root, LIMITS_FILE), 'utf8'))
  const rules = layerRules(root)
  const policy = checkPolicy(root, revision, rules)
  const activity = gitActivity(root)
  const nodes = summarizeSources(graph.sources, activity.counts, limits)
  const prior = baseNodes(root, revision)
  const coverage = readCoverage(root, graph.sources.keys())
  const reviews = readReviews(root)
  for (const node of nodes) {
    const facts = graph.facts.get(node.path)
    if (!facts) throw new Error('Missing source measurements for ' + node.path)
    node.priority = priorityFor(node, {
      facts,
      commits: activity.commits,
      coverage: coverage.records.get(node.path) ?? null,
      review: reviews.get(node.path) ?? null,
      delta: prior ? couplingDelta(node, prior.get(node.path)) : null,
    })
  }
  return {
    revision: git(root, 'rev-parse', '--short=12', 'HEAD'),
    base: revision || null,
    previousEdges: prior ? [...prior.values()].reduce((sum, node) => sum + node.runtime, 0) : null,
    commits: activity.commits,
    issues: [...graph.issues, ...policy.issues],
    advisories: advisories(nodes, graph.facts),
    warnings: coverage.warnings,
    policy: { rules, changes: policy.changes },
    nodes,
  }
}
