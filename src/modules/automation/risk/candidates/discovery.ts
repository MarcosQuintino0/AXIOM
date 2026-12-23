import { isRecord, requireThat as check } from '../../../../core/shared/assertions.js'
import { codeClaims } from './code-hints.js'
import { contractClaims } from './contract-hints.js'
import { printable, type RawClaim, records } from './hinted.js'
import { parseFieldPlan } from './input.js'
import type { FieldPlan, OperationPlan } from './types.js'

interface Imported {
  endpoint: string
  fields: RawClaim[]
  pending: string[]
}

const ENDPOINT = /^(?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS) \/\S*$/u

/** Path parameter spelling may differ between a contract and server code. */
const canonical = (endpoint: string) =>
  endpoint.replace(/\/(?:\{[^/{}]+\}|:[a-zA-Z_]\w*)(?=\/|$)/gu, '/{}')

function idOf(endpoint: string, taken: Set<string>) {
  const slug = endpoint
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, '-')
    .replace(/^-+|-+$/gu, '')
    .slice(0, 90)
  let id = slug || 'operation'
  for (let index = 2; taken.has(id); index += 1) id = slug + '-' + index
  taken.add(id)
  return id
}

function register(found: Map<string, Imported>, endpoint: string) {
  const key = canonical(endpoint)
  const entry = found.get(key) ?? { endpoint, fields: [], pending: [] }
  found.set(key, entry)
  return entry
}

function inventory(report: Record<string, unknown>) {
  const found = new Map<string, Imported>()
  const unlinked: string[] = []
  for (const item of records(report.operations)) {
    const endpoint = printable(item.operation, 500)
    if (!endpoint || !ENDPOINT.test(endpoint)) {
      unlinked.push('Há uma operação descoberta sem método e caminho válidos.')
      continue
    }
    const entry = register(found, endpoint)
    for (const source of records(item.sources)) {
      if (!isRecord(source.constraints)) continue
      const label = printable(source.sourceId, 500) ?? 'contract'
      const claims = contractClaims(source.constraints, label)
      entry.fields.push(...claims.fields)
      entry.pending.push(...claims.pending)
    }
  }
  return { found, unlinked }
}

function addCodeClaims(
  report: Record<string, unknown>,
  found: Map<string, Imported>,
  unlinked: string[],
) {
  for (const { endpoint, claim, doubt } of codeClaims(report)) {
    if (doubt) unlinked.push(doubt)
    if (!endpoint || !claim) continue
    if (ENDPOINT.test(endpoint)) register(found, endpoint).fields.push(claim)
    else unlinked.push('Pista de código com método desconhecido: ' + claim.name)
  }
}

/**
 * Turn a saved `automation api discover` report into a field plan. Every imported claim keeps its
 * origin and stays pending review; nothing here is an approved rule.
 */
export function fieldsFromDiscovery(value: unknown): FieldPlan {
  check(isRecord(value) && Array.isArray(value.operations), 'Expected an api discover report')
  const { found, unlinked } = inventory(value)
  addCodeClaims(value, found, unlinked)
  if (Array.isArray(value.unavailable) && value.unavailable.length)
    unlinked.push('Há fontes indisponíveis na descoberta. O que ficou de fora?')
  const taken = new Set<string>()
  const operations = [...found.values()].map(({ endpoint, fields, pending }) => ({
    id: idOf(endpoint, taken),
    endpoint,
    fields,
    pending: fields.length
      ? [...new Set(pending)]
      : [...new Set([...pending, 'Nenhuma pista de campo. Que campos a operação recebe?'])],
  }))
  return parseFieldPlan({ schema: 1, operations, pending: [...new Set(unlinked)] })
}

function append(target: OperationPlan, extra: OperationPlan): OperationPlan {
  return {
    ...target,
    fields: [...target.fields, ...extra.fields],
    pending: [...new Set([...target.pending, ...extra.pending])],
  }
}

/** Add discovered claims to declared operations of the same endpoint, so disagreements show. */
export function mergePlans(plan: FieldPlan, discovered: FieldPlan): FieldPlan {
  const operations = [...plan.operations]
  const taken = new Set(operations.map((item) => item.id))
  for (const extra of discovered.operations) {
    const key = canonical(extra.endpoint ?? '')
    const index = operations.findIndex(
      (item) => item.endpoint !== undefined && canonical(item.endpoint) === key,
    )
    const target = operations[index]
    if (target) operations[index] = append(target, extra)
    else {
      const id = taken.has(extra.id) ? idOf(extra.endpoint ?? extra.id, taken) : extra.id
      taken.add(id)
      operations.push({ ...extra, id })
    }
  }
  return { ...plan, operations, pending: [...plan.pending, ...discovered.pending] }
}
