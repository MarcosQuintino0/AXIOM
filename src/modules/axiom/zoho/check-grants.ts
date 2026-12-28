/**
 * Local checks that the operator authorized for tickets of a real queue. Only the operator writes
 * them, in `verifications.json` of the AXIOM folder. Nothing here comes from HTTP or from Zoho.
 */
import { lstatSync } from 'node:fs'
import { join } from 'node:path'

import { readLocal } from '../../../context/knowledge/paths.js'
import { object } from '../../../context/knowledge/validation.js'
import { authorizedOrigin, checkedProbes, type Probe } from '../probes.js'
import { isId } from './sprints-routes.js'

export const grantFile = 'verifications.json'
const maxProducts = 200
const maxTickets = 200
const maxLines = 12

/** What one ticket may read in the lab, and the identity that each part must match. */
export interface CheckGrant {
  /** Zoho project of the ticket. */
  project: string
  /** Loopback origin. It must be the one registered for the product. */
  base: string
  /** Internal identifier of the ticket and the number that a person recognises. */
  item: string
  number: number
  /** Field of the lab that tells its version. It is read before and after the checks. */
  version: Omit<Probe, 'name'>
  /** What the operator says that the checks answer. */
  criteria: string[]
  /** What the operator knows that no check answers. */
  uncovered: string[]
  checks: Probe[]
}
export type GrantReading =
  { state: 'ready'; grant: CheckGrant } | { state: 'missing' } | { state: 'damaged' }

function demand(condition: unknown): asserts condition {
  if (!condition) throw new Error('Untrusted check grant')
}

function line(value: unknown) {
  demand(typeof value === 'string' && value.length > 0 && value.length <= 500)
  demand(value === value.trim() && !/\p{Cc}/u.test(value))
  return value
}
function lines(value: unknown) {
  demand(Array.isArray(value) && value.length <= maxLines)
  return Array.from(value, line)
}
const unique = (values: string[]) => new Set(values).size === values.length

function probe(value: unknown): Probe {
  const { name, path, field, expected } = object(value, ['name', 'path', 'field', 'expected'])
  return { name: line(name), path: line(path), field: line(field), expected: line(expected) }
}

function ticket(value: unknown): Omit<CheckGrant, 'project' | 'base'> {
  const raw = object(value, ['item', 'number', 'version', 'criteria', 'uncovered', 'checks'])
  const { item, number, uncovered = [] } = raw
  demand(isId(item) && typeof number === 'number' && Number.isSafeInteger(number) && number > 0)
  const { path, field, expected } = object(raw.version, ['path', 'field', 'expected'])
  const version = { path: line(path), field: line(field), expected: line(expected) }
  demand(Array.isArray(raw.checks) && raw.checks.length > 0)
  const checks = checkedProbes(Array.from(raw.checks, probe))
  checkedProbes([{ name: 'version', ...version }])
  demand(unique(checks.map(({ name }) => name)))
  const criteria = lines(raw.criteria)
  demand(criteria.length > 0)
  return { item, number, version, criteria, uncovered: lines(uncovered), checks }
}

function product(value: unknown) {
  const { id, project, base, tickets } = object(value, ['id', 'project', 'base', 'tickets'])
  demand(isId(project) && Array.isArray(tickets) && tickets.length <= maxTickets)
  const target = line(base)
  authorizedOrigin(target)
  const grants = Array.from(tickets, ticket).map((entry) => ({ ...entry, project, base: target }))
  demand(unique(grants.map(({ item }) => item)))
  return { id: line(id), grants }
}

function parse(data: unknown) {
  const { schema, products } = object(data, ['schema', 'products'])
  demand(schema === 1 && Array.isArray(products) && products.length <= maxProducts)
  const entries = Array.from(products, product)
  demand(unique(entries.map(({ id }) => id)))
  return entries
}

/**
 * Authorization of one ticket. One error anywhere refuses the whole file, and the answer never
 * carries a path or the text of the error.
 */
export function readGrant(folder: string, productId: string, item: string): GrantReading {
  try {
    if (!lstatSync(join(folder, grantFile), { throwIfNoEntry: false })) return { state: 'missing' }
    const found = parse(readLocal(folder, grantFile)).find(({ id }) => id === productId)
    const grant = found?.grants.find((entry) => entry.item === item)
    return grant ? { state: 'ready', grant } : { state: 'missing' }
  } catch {
    return { state: 'damaged' }
  }
}

/** Start of a file with only checked identifiers. Its empty texts are refused until filled. */
export function grantSample(
  id: string,
  { project, base, item, number }: Pick<CheckGrant, 'project' | 'base' | 'item' | 'number'>,
) {
  const version = { path: '', field: '', expected: '' }
  const checks = [{ name: '', ...version }]
  const tickets = [{ item, number, version, criteria: [''], uncovered: [], checks }]
  return JSON.stringify({ schema: 1, products: [{ id, project, base, tickets }] }, undefined, 2)
}
