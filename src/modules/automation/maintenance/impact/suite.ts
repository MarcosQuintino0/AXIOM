import type { MaintenanceContext, OperationLink } from '../model.js'
import { compareText } from '../view.js'
import { buildGraph, type Graph, type Reach } from './graph.js'

export interface ReachedCase {
  id: string
  spec: string
  reach: Reach
}

/** What one change directly touches, before dependencies and widening. */
export interface Seed {
  cases: ReachedCase[]
  rules: string[]
  requirements: string[]
  files: string[]
}

type ItemRisk = 'high' | 'medium' | 'low'

/** One change aimed at one queue item. */
export interface Signal extends Seed {
  origin: 'contract' | 'rule' | 'file'
  /** Changed endpoint, rule code or file. */
  subject: string
  detail: string
  item: { id: string; operation: string | null }
  risk: ItemRisk
  /** Reasons why the reach cannot be trusted; any of them widens the item. */
  doubts: string[]
  questions: string[]
}

export interface Suite {
  context: MaintenanceContext
  graph: Graph
  links: OperationLink[]
  domains: ReadonlyMap<string, string>
}

/** Join sorted and without repetition, ordered by code unit. */
export function sorted(values: Iterable<string>) {
  return [...new Set(values)].sort(compareText)
}

/** Keep one entry per case and spec, where direct reach wins, in a stable order. */
export function mergeCases(cases: Iterable<ReachedCase>) {
  const found = new Map<string, ReachedCase>()
  for (const item of cases) {
    const key = JSON.stringify([item.id, item.spec])
    if (found.get(key)?.reach !== 'direct') found.set(key, item)
  }
  return [...found.keys()].sort(compareText).flatMap((key) => found.get(key) ?? [])
}

/** Union of several seeds. */
export function mergeSeeds(seeds: Seed[]): Seed {
  return {
    cases: mergeCases(seeds.flatMap((seed) => seed.cases)),
    rules: sorted(seeds.flatMap((seed) => seed.rules)),
    requirements: sorted(seeds.flatMap((seed) => seed.requirements)),
    files: sorted(seeds.flatMap((seed) => seed.files)),
  }
}

/** Build the indexes shared by every kind of change. */
export function openSuite(context: MaintenanceContext): Suite {
  const { inventory, requirements, baseline, catalog } = context
  const links = [...requirements.operations]
  const known = new Set(links.map(({ id }) => id))
  for (const link of baseline?.requirements.operations ?? [])
    if (!known.has(link.id)) links.push(link)
  const domains = new Map<string, string>()
  for (const { code, domain } of [...(baseline?.rules ?? []), ...catalog.rules])
    domains.set(code, domain)
  const graph = buildGraph(inventory.selection.project, inventory.specs)
  return { context, graph, links, domains }
}

/** Inventoried cases with the given ID. */
export function casesById(suite: Suite, ids: Iterable<string>, reach: Reach): ReachedCase[] {
  const wanted = new Set(ids)
  return suite.context.inventory.cases
    .filter(({ id }) => wanted.has(id))
    .map(({ id, file }) => ({ id, spec: file, reach }))
}

/** Cases of every spec that reaches the file. */
export function casesReaching(suite: Suite, file: string): ReachedCase[] {
  const specs = suite.graph.reach(file)
  return suite.context.inventory.cases.flatMap(({ id, file: spec }) => {
    const reach = specs.get(spec)
    return reach ? [{ id, spec, reach }] : []
  })
}

/** A rule reaches its catalog cases and the cases of the requirements that cite it. */
export function ruleSeed(suite: Suite, code: string, extraCases: string[] = []): Seed {
  const { catalog, requirements } = suite.context
  const cited = [...requirements.requirements, ...requirements.transitions].filter(
    (item) => item.rule === code,
  )
  const linked = catalog.rules.find((rule) => rule.code === code)?.cases ?? []
  const ids = [...linked.map(({ id }) => id), ...cited.map((item) => item.case), ...extraCases]
  return {
    cases: mergeCases(casesById(suite, ids, 'direct')),
    rules: [code],
    requirements: sorted(cited.map(({ id }) => id)),
    files: [],
  }
}

/** Everything that the requirements, the risk file and the client files tie to one operation. */
export function operationSeed(suite: Suite, id: string): Seed {
  const { requirements, operations } = suite.context
  const own = requirements.requirements.filter((item) => item.operation === id)
  const declared = operations.find((item) => item.id === id)
  const rules = sorted([
    ...own.map((item) => item.rule),
    ...(declared?.rules.map((item) => item.code) ?? []),
  ])
  const clients = suite.links.find((link) => link.id === id)?.clients ?? []
  const cases = [
    ...own.map((item) => item.case),
    ...(declared?.covered.flatMap((item) => item.cases) ?? []),
  ]
  return mergeSeeds([
    {
      cases: casesById(suite, cases, 'direct'),
      rules: [],
      requirements: own.map((item) => item.id),
      files: clients,
    },
    ...rules.map((code) => ruleSeed(suite, code)),
    ...clients.map((file) => ({
      cases: casesReaching(suite, file),
      rules: [],
      requirements: [],
      files: [],
    })),
  ])
}

/** Declared operations that cite a rule through a requirement or the risk file. */
export function operationsOfRule(suite: Suite, code: string) {
  const { requirements, operations } = suite.context
  return sorted([
    ...requirements.requirements.filter((item) => item.rule === code).map((item) => item.operation),
    ...operations
      .filter((item) => item.rules.some((rule) => rule.code === code))
      .map((item) => item.id),
  ])
}

/** Say which specs make the reach of a support file unknown. */
export function graphDoubts(suite: Suite, file: string) {
  const reached = suite.graph.reach(file)
  const open = sorted(suite.graph.incomplete).filter((spec) => !reached.has(spec))
  return open.length
    ? [
        'Há imports que a leitura estática não resolve em ' +
          open.join(', ') +
          '. Algum deles usa ' +
          file +
          '?',
      ]
    : []
}
