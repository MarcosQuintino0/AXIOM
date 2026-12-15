import { readKnowledge, readKnowledgeScope } from '../../context/knowledge/index.js'
import { scopedPath } from '../../context/safety.js'
import type { ProductInput } from '../../contracts/product-map.js'
import { requireThat as check } from '../../core/shared/assertions.js'
import { knowledgeAuthority } from './evidence/knowledge.js'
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

function restrict(input: ProductInput, criteria: ProductInput['criteria']) {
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

/** Missing authorized records and their dependent tests never enter the exported projection. */
export function applyKnowledge(root: string, input: ProductInput, value: unknown) {
  if (value === undefined) return input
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
  const byId = new Map(refs.map((ref) => [ref.id, ref]))
  const view = readKnowledge(root, scope)
  const criteria = input.criteria.flatMap((row) => {
    const ref = byId.get(row.id)
    if (!ref) return [row]
    const decision = knowledgeAuthority(view, input.delivery, ref, row.expected)
    if (!decision) return []
    const next = { ...row }
    delete next.reviewer
    return [{ ...next, ...decision }]
  })
  return restrict(input, criteria)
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

/** The caller chooses QA folders; the bridge checks each mission and evidence hash. */
export async function appendSessions(
  root: string,
  input: ProductInput,
  value: unknown,
  original: ProductInput,
) {
  if (value === undefined && input.bindings.every((binding) => binding.sessionStep === undefined))
    return input
  const declared = new Set(original.bindings.map((binding) => binding.id))
  const visible = new Set(input.bindings.map((binding) => binding.id))
  const rejected = sessionBindings(input)
  const supported = new Set<string>()
  const sessions = entries(value === undefined ? [] : value, session, 500)
  unique(sessions, 'session')
  const observations = [...input.observations]
  for (const config of sessions) {
    check(
      config.links.length && config.links.every((ref) => declared.has(ref.binding)),
      'Expected registered session bindings',
    )
    const links = config.links.filter((ref) => visible.has(ref.binding))
    if (!links.length) continue
    const folder = await scopedPath(root, config.path)
    const scope = {
      ...config,
      links,
      session: config.id,
      delivery: config.delivery ?? input.delivery,
    }
    check(
      scope.delivery.organization === input.delivery.organization &&
        scope.delivery.product === input.delivery.product,
      'Session belongs to a different product',
    )
    const results = readSessionEvidence(folder, scope, input.bindings, input.criteria)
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
