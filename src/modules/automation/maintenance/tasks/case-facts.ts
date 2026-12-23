import { casesReaching, openSuite, sorted } from '../impact/suite.js'
import type { AttemptEvidence, MaintenanceContext, Requirement } from '../model.js'
import { assessCurrent, readingsFor } from '../proof.js'

/** What is known about one case that has requirements or transitions. */
export interface CaseFacts {
  id: string
  requirements: Requirement[]
  transitions: number
  specs: string[]
  operations: string[]
  /** Client files of declared operations that the specs of the case import. */
  reach: string[]
  /** Labels of comparisons that the current run confirms and no requirement declares. */
  undeclared: string[]
  protectedOrCritical: boolean
  onlyCaseOfRule: boolean
  proven: boolean
  uncertain: boolean
}

function byCase<T>(items: T[], key: (item: T) => string) {
  const groups = new Map<string, T[]>()
  for (const item of items) {
    const group = groups.get(key(item))
    if (group) group.push(item)
    else groups.set(key(item), [item])
  }
  return groups
}

function ruleCases({ requirements, catalog }: MaintenanceContext) {
  const found = new Map<string, Set<string>>()
  const add = (rule: string, id: string) => found.set(rule, (found.get(rule) ?? new Set()).add(id))
  for (const item of [...requirements.requirements, ...requirements.transitions])
    add(item.rule, item.case)
  for (const rule of catalog.rules) for (const { id } of rule.cases) add(rule.code, id)
  return found
}

function undeclared(attempts: AttemptEvidence[], own: Requirement[]) {
  return sorted(
    attempts.flatMap(({ readings }) =>
      readings
        .filter(
          (reading) =>
            reading.outcome === 'match' && !own.some((item) => readingsFor(item, [reading]).length),
        )
        .map(({ criterion, subject }) => criterion + ' ' + subject.target + '.' + subject.field),
    ),
  )
}

/** Index the current run by case, so that each proof only looks at its own attempts. */
function runByCase({ current }: MaintenanceContext) {
  const attempts = byCase(current?.attempts ?? [], ({ attempt }) => attempt.caseId)
  const expected = byCase(current?.batch.expected ?? [], ({ caseId }) => caseId)
  return (id: string) => ({
    attempts: attempts.get(id) ?? [],
    run: current && {
      ...current,
      attempts: attempts.get(id) ?? [],
      batch: { ...current.batch, expected: expected.get(id) ?? [] },
    },
  })
}

function reachByCase(context: MaintenanceContext) {
  const suite = openSuite(context)
  const clients = sorted(context.requirements.operations.flatMap((item) => item.clients))
  const found = new Map<string, string[]>()
  for (const file of clients)
    for (const { id } of casesReaching(suite, file)) {
      const list = found.get(id) ?? []
      if (list.at(-1) !== file) list.push(file)
      found.set(id, list)
    }
  return { found, incomplete: new Set(suite.graph.incomplete) }
}

/** Collect the facts of every case that has at least one requirement or transition. */
export function caseFacts(context: MaintenanceContext): Map<string, CaseFacts> {
  const { requirements, transitions } = context.requirements
  const owned = byCase(requirements, (item) => item.case)
  const ordered = byCase(transitions, (item) => item.case)
  // Cases that are the only one of some rule, linked by the catalog or by a requirement.
  const alone = new Set(
    [...ruleCases(context).values()].flatMap((ids) => (ids.size === 1 ? [...ids] : [])),
  )
  const specs = byCase(context.inventory.cases, ({ id }) => id)
  const runs = runByCase(context)
  const reach = reachByCase(context)
  const facts = sorted([...owned.keys(), ...ordered.keys()]).map((id): [string, CaseFacts] => {
    const own = owned.get(id) ?? []
    const states = ordered.get(id) ?? []
    const { run, attempts } = runs(id)
    const files = sorted((specs.get(id) ?? []).map(({ file }) => file))
    const excluded = (specs.get(id) ?? []).some((item) => item.excluded)
    return [
      id,
      {
        id,
        requirements: own,
        transitions: states.length,
        specs: files,
        operations: sorted(own.map(({ operation }) => operation)),
        reach: reach.found.get(id) ?? [],
        undeclared: undeclared(attempts, own),
        protectedOrCritical: own.some((item) => item.protects !== undefined || item.critical),
        onlyCaseOfRule: alone.has(id),
        proven: own.every((item) => assessCurrent(item, run).state === 'proven'),
        uncertain:
          !files.length ||
          excluded ||
          files.some((file) => reach.incomplete.has(file)) ||
          context.current?.freshness !== 'current',
      },
    ]
  })
  return new Map(facts)
}
