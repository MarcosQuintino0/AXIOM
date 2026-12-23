import { safeLabel } from '../../../../context/safety.js'
import type { Constraint, Location, OperationLink, RouteHint, ValidatorHint } from './types.js'

export interface Signature {
  type: string
  use: ModelUse
}

export interface ModelUse {
  location: Location
  routes: RouteHint[]
  ambiguity: string[]
}

export interface FieldOwner {
  sourceId: string
  model: string | null
  field: string
  uses: ModelUse[]
  unlinkedReason: string
}

const maxUses = 20
const maxRoutesPerUse = 10

function operations(uses: ModelUse[]) {
  const truncated = uses.length > maxUses || uses.some((use) => use.routes.length > maxRoutesPerUse)
  const found: OperationLink[] = uses
    .slice(0, maxUses)
    .flatMap((use) =>
      use.routes
        .slice(0, maxRoutesPerUse)
        .map(({ line, method, path }) => ({ line, method, path })),
    )
  const links = [...new Map(found.map((link) => [JSON.stringify(link), link])).values()]
  return { links, truncated }
}

/** Own the constraints declared directly on a route parameter. */
export function parameterOwner(
  sourceId: string,
  field: string,
  location: Location,
  routes: RouteHint[],
): FieldOwner {
  const uses = [{ location, routes, ambiguity: [] }]
  const unlinkedReason = 'no-route-signature-in-source'
  return { sourceId, model: null, field: safeLabel(field, 120), uses, unlinkedReason }
}

/** Own the constraints of one model field, linked only through unambiguous signatures. */
export function modelOwner(
  sourceId: string,
  names: { model: string; field: string },
  signatures: Signature[],
  duplicated: boolean,
): FieldOwner {
  const uses = duplicated
    ? []
    : signatures.filter((item) => item.type === names.model).map((item) => item.use)
  const missing = signatures.length ? 'type-not-in-route-signature' : 'no-route-signature-in-source'
  return {
    sourceId,
    model: safeLabel(names.model, 120),
    field: safeLabel(names.field, 120),
    uses,
    unlinkedReason: duplicated ? 'ambiguous-type-name' : missing,
  }
}

/** List the type names declared more than once, which cannot be linked unambiguously. */
export function repeatedNames(names: string[]) {
  const seen = new Set<string>()
  return new Set(names.filter((name) => seen.size === seen.add(name).size))
}

/** Attach provenance to constraints and link them only to the signatures that name their owner. */
export function validatorHints(owner: FieldOwner, constraints: Constraint[]): ValidatorHint[] {
  if (!constraints.length) return []
  const { links, truncated } = operations(owner.uses)
  const locations = new Set(owner.uses.map((use) => use.location))
  const location = locations.size === 1 ? [...locations][0] : undefined
  const shared = owner.uses.slice(0, maxUses).flatMap((use) => use.ambiguity)
  if (truncated) shared.push('operations-truncated')
  return constraints.map((constraint) => ({
    ...constraint,
    ambiguity: [...new Set([...constraint.ambiguity, ...shared])],
    sourceId: owner.sourceId,
    model: owner.model,
    field: owner.field,
    location: location ?? 'unknown',
    origin: 'code-hint',
    authority: 'unreviewed',
    operations: links,
    unlinkedReason: links.length ? null : owner.unlinkedReason,
  }))
}
