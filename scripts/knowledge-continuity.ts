import { resolve } from 'node:path'

import {
  continuity,
  type ContinuityProjection,
} from '../src/context/knowledge/memory-continuity.js'
import { parseComponent, parseLedger } from '../src/context/knowledge/memory-parse.js'
import type { MemoryLedger } from '../src/context/knowledge/memory-types.js'
import { readLocal } from '../src/context/knowledge/paths.js'
import { identifier, object, parseScope } from '../src/context/knowledge/validation.js'
import { requireThat as check } from '../src/core/shared/assertions.js'

function readGrant(input: unknown) {
  const raw = object(input, ['knowledge', 'scope', 'components'])
  const grant = parseScope(raw.knowledge)
  check(identifier(raw.scope) && grant.sources.length > 0, 'Missing memory scope or sources')
  const pins = raw.components
  check(Array.isArray(pins) && pins.length > 0 && pins.length <= 1000, 'Missing current versions')
  const components = Array.from(pins, parseComponent)
  const ids = new Set(components.map(({ id }) => id))
  check(ids.size === components.length, 'Duplicate component')
  const product = { organization: grant.organization, product: grant.product, scope: raw.scope }
  return { grant, product, components, ids }
}

function checkAccess(ledger: MemoryLedger, access: ReturnType<typeof readGrant>) {
  const pins = new Map(access.components.map(({ id, version }) => [id, version]))
  check(
    new Set(ledger.components.map(({ id }) => id)).size === ledger.components.length,
    'Duplicate version',
  )
  check(
    ledger.components.every(({ id, version }) => pins.get(id) === version),
    'Stale grant',
  )
  check(
    new Set(ledger.aliases.map(({ from }) => from)).size === ledger.aliases.length,
    'Ambiguous alias',
  )
  const sources = new Set(access.grant.sources)
  for (const fact of ledger.facts) {
    check(sources.has(fact.source.id), 'Source outside grant')
    if (fact.confirmation) check(sources.has(fact.confirmation.source.id), 'Check outside grant')
    const required = [fact.component, ...(fact.dependsOn ?? [])]
    check(
      required.every(({ id }) => access.ids.has(id)),
      'Unpinned component',
    )
  }
}

/**
 * Read only the explicitly granted local ledger. Fail the whole query for partial access:
 * dropping an inaccessible source could silently turn a conflict into a trusted value.
 */
export function planContinuity([directory, file, plan, ...extra]: string[]) {
  try {
    check(directory && file && plan && !extra.length, 'Expected QA_ROOT GRANT.json PLAN.json')
    const root = resolve(directory)
    const access = readGrant(readLocal(root, file))
    const { paths } = object(readLocal(root, plan), ['paths'])
    check(Array.isArray(paths) && paths.length <= 12, 'Expected plan paths')
    for (const path of paths) {
      const { component } = object(path, ['id', 'component', 'keys'])
      check(identifier(component) && access.ids.has(component), 'Unknown plan component')
    }
    const ledger = parseLedger(readLocal(root, 'memory.json'))
    checkAccess(ledger, access)
    return continuity(
      { ...ledger, components: access.components },
      {
        product: access.product,
        delivery: access.grant.version,
        asOf: access.grant.asOf,
        paths,
      },
    )
  } catch {
    throw new Error('Continuity unavailable. Check the local grant, plan and memory.json.')
  }
}

function quoted(value: string) {
  return JSON.stringify(value).replaceAll('\u2028', '\\u2028').replaceAll('\u2029', '\\u2029')
}

/** Keep provenance once per fact, even when several planned paths use the same rule. */
export function briefContinuity({
  product,
  delivery,
  asOf,
  references,
  paths,
}: ContinuityProjection) {
  const lines = [
    `${product.organization}/${product.scope}/${product.product} ${quoted(delivery)} | data declarada ${asOf}`,
    'Sem veredito. Investigue também os itens omitidos.',
  ]
  if (!paths.length) return [...lines, 'Sem pistas vinculadas.'].join('\n')
  if (references.length) lines.push('Reconferir na fonte atual')
  for (const { id, component, key, expected, source } of references) {
    const linked = paths.filter((path) => path.recheck.includes(id)).map((path) => path.id)
    lines.push(
      `${linked.join(',')} / ${component} / ${key} = ${quoted(expected)} [${id} | ${source.kind} ${source.id} rev ${quoted(source.revision)}]`,
    )
  }
  for (const path of paths) {
    if (path.revalidate.length) lines.push(`Revalidar ${path.id} / ${path.revalidate.join(', ')}`)
  }
  return lines.join('\n')
}

/** Only the final optional flag changes the rendering of the same authorized projection. */
export function continuityCommand(args: string[]) {
  const brief = args.length === 4 && args.at(-1) === '--brief'
  const projection = planContinuity(brief ? args.slice(0, -1) : args)
  return brief ? briefContinuity(projection) : JSON.stringify(projection)
}
