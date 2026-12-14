import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { type ArchitectureIssue, type Dependency, inspectArchitecture } from '../architecture.js'
import { type Limits, LIMITS_FILE, parseLimits } from '../quality-budget.js'

export interface FileSummary {
  path: string
  imports: Dependency[]
  consumers: string[]
  runtime: number
  changes: number
  debt: Record<string, number>
}

export interface DependencyMap {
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

function git(root: string, ...args: string[]) {
  return execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  }).trim()
}

/** Resolve architecture, the approved lint register and recent Git activity in one checkout. */
export function collectMap(root: string): DependencyMap {
  const graph = inspectArchitecture(join(root, 'src'))
  const limits = parseLimits(readFileSync(join(root, LIMITS_FILE), 'utf8'))
  const activity = summarizeActivity(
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
  return {
    revision: git(root, 'rev-parse', '--short=12', 'HEAD'),
    commits: activity.commits,
    issues: graph.issues,
    nodes: summarizeSources(graph.sources, activity.counts, limits),
  }
}
