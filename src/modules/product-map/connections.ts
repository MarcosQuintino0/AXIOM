import {
  type KnowledgeView,
  readKnowledge,
  readKnowledgeScope,
} from '../../context/knowledge/index.js'
import { scopedPath } from '../../context/safety.js'
import type { Criterion, Delivery, ProductInput } from '../../contracts/product-map.js'
import { requireThat as check } from '../../core/shared/assertions.js'
import {
  type KnowledgeAuthorityReference,
  prepareKnowledgeAuthority,
} from './evidence/knowledge.js'
import { readSessionEvidence } from './evidence/session.js'
import { relativeSource } from './files.js'
import {
  assertionStep,
  entries,
  fields,
  label,
  parseDelivery,
  unique,
  validateLinks,
} from './validation.js'

function reference(value: unknown) {
  const raw = fields(value, 'criterion item decision digest')
  return {
    id: label(raw.criterion),
    item: label(raw.item),
    decision: label(raw.decision),
    digest: label(raw.digest),
  }
}

/** Keep only the selected criteria, their bindings and the observations of those bindings. */
export function restrictCriteria(input: ProductInput, criteria: ProductInput['criteria']) {
  const retained = new Set(criteria.map((row) => row.id))
  const bindings = input.bindings.filter((row) => retained.has(row.criterion))
  const allowed = new Set(bindings.map((test) => test.id))
  return {
    ...input,
    criteria,
    bindings,
    observations: input.observations.filter((obs) => allowed.has(obs.binding)),
  }
}

/** Read the granted knowledge view once and validate every criterion reference of the catalog. */
export function readKnowledgeReferences(root: string, input: ProductInput, value: unknown) {
  const config = fields(value, 'scopeFile references')
  const scope = readKnowledgeScope(root, label(config.scopeFile))
  const { organization, product, version } = input.delivery
  check(
    scope.organization === organization && scope.product === product && scope.version === version,
    'Knowledge scope mismatch',
  )
  const refs = entries(config.references, reference)
  const known = new Set(input.criteria.map((row) => row.id))
  unique(refs, 'knowledge reference')
  check(
    refs.every((ref) => known.has(ref.id)),
    'Unknown knowledge criterion',
  )
  const references = new Map(refs.map((ref) => [ref.id, ref]))
  return { view: readKnowledge(root, scope), references, scope }
}

/**
 * Prepare one view to authorize several criteria of the same delivery. Each result equals the one
 * of `authorizedCriterion`. Use it within a single operation and never keep it across reads.
 */
export function prepareAuthorizedCriterion(
  view: KnowledgeView,
  delivery: Delivery,
): (ref: KnowledgeAuthorityReference, row: Criterion) => Criterion | null {
  const authorityOf = prepareKnowledgeAuthority(view, delivery)
  return (ref, row) => {
    const decision = authorityOf(ref, row.expected)
    if (!decision) return null
    const next = { ...row }
    delete next.reviewer
    return { ...next, ...decision }
  }
}

/** Replace the declared authority with the reviewed decision, or withhold an unavailable rule. */
export function authorizedCriterion(
  view: KnowledgeView,
  delivery: Delivery,
  ref: KnowledgeAuthorityReference,
  row: Criterion,
): Criterion | null {
  return prepareAuthorizedCriterion(view, delivery)(ref, row)
}

/** Withhold every unavailable rule. Criteria without a reference are returned unchanged. */
function availableCriteria(root: string, input: ProductInput, value: unknown) {
  const { view, references } = readKnowledgeReferences(root, input, value)
  const authorize = prepareAuthorizedCriterion(view, input.delivery)
  const criteria = input.criteria.flatMap((row) => {
    const ref = references.get(row.id)
    if (!ref) return [row]
    const authorized = authorize(ref, row)
    return authorized ? [authorized] : []
  })
  return { criteria, references }
}

/** Missing authorized records and their dependent tests never enter the exported projection. */
export function applyKnowledge(root: string, input: ProductInput, value: unknown) {
  if (value === undefined) return input
  return restrictCriteria(input, availableCriteria(root, input, value).criteria)
}

/**
 * Also withhold criteria without a knowledge reference. Call it before importing sessions, so that
 * a session used only by withheld criteria is never read.
 */
export function applyReferencedKnowledge(root: string, input: ProductInput, value: unknown) {
  const { criteria, references } = availableCriteria(root, input, value)
  return restrictCriteria(
    input,
    criteria.filter(({ id }) => references.has(id)),
  )
}

function assertionReference(value: unknown) {
  const raw = fields(value, 'binding link rule run step planHash resultHash')
  return {
    binding: label(raw.binding),
    link: label(raw.link),
    rule: label(raw.rule),
    run: label(raw.run),
    step: assertionStep(raw.step),
    planHash: label(raw.planHash),
    ...(raw.resultHash !== undefined && { resultHash: label(raw.resultHash) }),
  }
}

function session(value: unknown) {
  const raw = fields(value, 'path session missionHash links delivery')
  return {
    id: label(raw.session),
    delivery: raw.delivery === undefined ? undefined : parseDelivery(raw.delivery),
    path: relativeSource(raw.path),
    missionHash: label(raw.missionHash),
    links: entries(raw.links, assertionReference),
  }
}

function sessionBindings(input: ProductInput) {
  const reserved = new Set(
    input.bindings
      .filter((binding) => binding.sessionStep !== undefined)
      .map((binding) => binding.id),
  )
  check(
    input.observations.every((item) => !reserved.has(item.binding)),
    'Session bindings require sealed observations. Register external results in a separate binding',
  )
  return reserved
}

/** A declared session grant, validated before any folder is selected. */
export type SessionGrant = ReturnType<typeof session>

/** Validate every declared session against the original catalog before reading any folder. */
export function parseSessions(value: unknown, original: ProductInput): SessionGrant[] {
  const sessions = entries(value === undefined ? [] : value, session, 500)
  unique(sessions, 'session')
  const declared = new Set(original.bindings.map((binding) => binding.id))
  for (const config of sessions) {
    check(
      config.links.length && config.links.every((ref) => declared.has(ref.binding)),
      'Expected registered session bindings',
    )
  }
  return sessions
}

async function readGrantedSession(root: string, input: ProductInput, config: SessionGrant) {
  const folder = await scopedPath(root, config.path)
  const scope = { ...config, session: config.id, delivery: config.delivery ?? input.delivery }
  check(
    scope.delivery.organization === input.delivery.organization &&
      scope.delivery.product === input.delivery.product,
    'Session belongs to a different product',
  )
  return readSessionEvidence(folder, scope, input.bindings, input.criteria)
}

/** The caller chooses QA folders; the bridge checks each mission and evidence hash. */
export async function appendSessions(
  root: string,
  input: ProductInput,
  value: unknown,
  original: ProductInput,
) {
  if (value === undefined && input.bindings.every((binding) => binding.sessionStep === undefined))
    return input
  return appendParsedSessions(root, input, parseSessions(value, original))
}

/** Import sealed observations only for links whose bindings remain visible in the projection. */
export async function appendParsedSessions(
  root: string,
  input: ProductInput,
  sessions: readonly SessionGrant[],
) {
  const visible = new Set(input.bindings.map((binding) => binding.id))
  const rejected = sessionBindings(input)
  const supported = new Set<string>()
  const observations = [...input.observations]
  for (const config of sessions) {
    const links = config.links.filter((ref) => visible.has(ref.binding))
    if (!links.length) continue
    const results = await readGrantedSession(root, input, { ...config, links })
    for (const id of results.supportedBindings) supported.add(id)
    for (const id of results.rejectedBindings) rejected.add(id)
    observations.push(...results.observations)
  }
  const bindings = input.bindings.map((binding) =>
    rejected.has(binding.id) && !supported.has(binding.id)
      ? { ...binding, status: 'rejected' as const }
      : binding,
  )
  return validateLinks({ ...input, bindings, observations })
}
