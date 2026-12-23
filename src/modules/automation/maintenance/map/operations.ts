import { RISKS } from '../../risk/families.js'
import { planRisk } from '../../risk/plan.js'
import type { MaintenanceContext, Requirement } from '../model.js'
import { compareText } from '../view.js'
import { familyCells, familyColumns } from './matrix.js'
import type { Discovery, OperationNode, Pendency, RuleNode, SourceRef } from './model.js'
import { type Index, ruleNode } from './nodes.js'

type Discovered = Discovery['operations'][number]
type Assessment = ReturnType<typeof planRisk>['operations'][number]
type Link = MaintenanceContext['requirements']['operations'][number]

/** Everything that points at one endpoint, or at one ID that has no known endpoint. */
interface Group {
  endpoint: string | null
  ids: Set<string>
  discovered: Discovered[]
  links: Link[]
}

const canonical = (endpoint: string) =>
  // Parameter spelling differs between sources: {id}, :id and {reservaId} are the same place.
  endpoint.replace(/\/(?:\{[^/{}]+\}|:[a-zA-Z_]\w*)(?=\/|$)/gu, '/{}')

function collect(index: Index) {
  const groups = new Map<string, Group>()
  const group = (key: string, endpoint: string | null) => {
    const found = groups.get(key) ?? { endpoint, ids: new Set(), discovered: [], links: [] }
    groups.set(key, found)
    return found
  }
  for (const item of index.parts.discovery?.operations ?? [])
    group(canonical(item.operation), item.operation).discovered.push(item)
  const linked = new Map<string, Group>()
  for (const link of index.context.requirements.operations) {
    const found = group(canonical(link.endpoint), link.endpoint)
    found.links.push(link)
    found.ids.add(link.id)
    linked.set(link.id, found)
  }
  for (const { id } of index.context.operations)
    if (!linked.has(id)) group('id:' + id, null).ids.add(id)
  return [...groups.entries()]
    .sort(([left], [right]) => compareText(left, right))
    .map(([, value]) => value)
}

function sourcesOf(index: Index, discovered: Discovered[]): SourceRef[] {
  const paths = new Map(index.parts.discovery?.sources.map(({ id, path }) => [id, path]))
  return discovered
    .flatMap(({ sources }) => sources)
    .map((source) => ({
      id: source.sourceId,
      path: paths.get(source.sourceId) ?? null,
      pointer: source.pointer ?? null,
      line: source.line ?? null,
    }))
}

function officialRows(discovered: Discovered[]) {
  return discovered
    .flatMap(({ criteria }) => criteria)
    .map(({ criterion, revision, authority, covered, execution }) => ({
      criterion,
      revision,
      authority,
      covered,
      execution,
    }))
}

function queuePositions(index: Index, group: Group) {
  const names = new Set([...group.ids, ...(group.endpoint ? [group.endpoint] : [])])
  return index.parts.impact.queue
    .filter(
      ({ operation }) =>
        operation !== null &&
        (names.has(operation) || canonical(operation) === canonical(group.endpoint ?? '')),
    )
    .map(({ position }) => position)
}

function pendenciesOf(
  node: Omit<OperationNode, 'pendencies'>,
  assessments: Assessment[],
  unknownRules: string[],
  requirements: number,
): Pendency[] {
  const note = (code: string, detail: string | null = null) => ({ code, detail })
  return [
    ...(node.rules.length ? [] : [note('no-rule')]),
    ...(requirements ? [] : [note('no-requirement')]),
    ...(node.endpoint ? [] : [note('no-endpoint')]),
    ...unknownRules.map((code) => note('rule-not-in-catalog', code)),
    ...node.rules.flatMap((rule: RuleNode) => [
      ...(rule.gap ? [note('rule-gap', rule.code + ': ' + rule.gap)] : []),
      ...(rule.pending ? [note('rule-pending', rule.code + ': ' + rule.pending)] : []),
    ]),
    ...assessments.flatMap((item) => item.questions.map((question) => note('question', question))),
  ]
}

function linkedCases(rules: RuleNode[]) {
  const cases = rules.flatMap((rule) =>
    rule.cases.filter(({ steps }) => steps.length).map(({ id }) => id),
  )
  return [...new Set(cases)].sort(compareText)
}

function operationNode(
  index: Index,
  group: Group,
  position: number,
  scope: { columns: ReturnType<typeof familyColumns>; assessed: Assessment[] },
): OperationNode {
  const { context } = index
  const requirements = context.requirements.requirements.filter((item) =>
    group.ids.has(item.operation),
  )
  const assessments = scope.assessed.filter((item) => group.ids.has(item.id))
  const cited = [
    ...new Set([
      ...requirements.map((item: Requirement) => item.rule),
      ...assessments.flatMap((item) => item.context.rules.map((rule) => rule.code)),
    ]),
  ].sort(compareText)
  const known = new Map(context.catalog.rules.map((rule) => [rule.code, rule]))
  const rules = cited.flatMap((code) => {
    const rule = known.get(code)
    return rule ? [ruleNode(index, rule, requirements)] : []
  })
  const proofs = requirements.map((item) => ({
    item,
    state: index.proofs.get(item.id)?.state ?? ('not-executed' as const),
  }))
  const inventory = group.discovered.filter((item) => !item.missingFromInventory)
  const node = {
    anchor: 'op-' + position,
    endpoint: group.endpoint,
    ids: [...group.ids].sort(compareText),
    sources: sourcesOf(index, group.discovered),
    inInventory: inventory.length > 0,
    official: officialRows(group.discovered),
    possibleAliases: [
      ...new Set(group.discovered.flatMap((item) => item.possibleAliases ?? [])),
    ].sort(compareText),
    clients: [...new Set(group.links.flatMap(({ clients }) => clients))].sort(compareText),
    risk: RISKS.findLast((level) => assessments.some(({ risk }) => risk === level)) ?? null,
    rules,
    cases: linkedCases(rules),
    families: familyCells(scope.columns, proofs, assessments),
    queue: queuePositions(index, group),
  }
  const unknown = cited.filter((code) => !known.has(code))
  return { ...node, pendencies: pendenciesOf(node, assessments, unknown, requirements.length) }
}

/** Union of discovered, linked and risk operations, plus what belongs to none of them. */
export function buildOperations(index: Index) {
  const { context } = index
  const assessed = planRisk(context.operations).operations
  const columns = familyColumns(assessed, context.requirements.requirements)
  const operations = collect(index).map((group, position) =>
    operationNode(index, group, position + 1, { columns, assessed }),
  )
  const ids = new Set(operations.flatMap((item) => item.ids))
  const orphans = context.requirements.requirements.filter((item) => !ids.has(item.operation))
  const attached = new Set(operations.flatMap((item) => item.rules.map(({ code }) => code)))
  const rules = context.catalog.rules
    .filter(({ code }) => !attached.has(code))
    .sort((left, right) => compareText(left.code, right.code))
  return { operations, columns, orphans, rules }
}
