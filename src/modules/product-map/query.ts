import type { KnowledgeView } from '../../context/knowledge/index.js'
import type { Criterion, Delivery, ProductInput } from '../../contracts/product-map.js'
import { requireThat as check } from '../../core/shared/assertions.js'
import { refreshCatalog } from './catalog.js'
import {
  appendParsedSessions,
  authorizedCriterion,
  parseSessions,
  readKnowledgeReferences,
  restrictCriteria,
  type SessionGrant,
} from './connections.js'
import { createEvaluationContext } from './engine/attempts.js'
import { sameDelivery } from './engine/delivery.js'
import { assessCriterion, executionOf } from './engine/verification.js'
import type { KnowledgeAuthorityReference } from './evidence/knowledge.js'
import { readMapJson } from './files.js'
import { catalogFields, fields, label, parseCatalog, parseDelivery } from './validation.js'

type ProofOutcome = 'passed' | 'failed'

interface CriterionRequest {
  delivery: Delivery
  criterion: string
  revision: string
  scopeFile: string
}

interface CriterionProof {
  binding: string
  run: string
  outcome: ProofOutcome
}

interface Authorization {
  view: KnowledgeView
  ref: KnowledgeAuthorityReference
}

const unavailable = { schema: 1, status: 'unavailable' } as const

function parseRequest(value: unknown): CriterionRequest {
  const raw = fields(value, 'schema blind delivery criterion revision scopeFile')
  check(raw.schema === 1, 'Expected criterion request schema 1')
  check(raw.blind === false, 'Blind or unspecified requests cannot query the product map')
  return {
    delivery: parseDelivery(raw.delivery),
    criterion: label(raw.criterion),
    revision: label(raw.revision),
    scopeFile: label(raw.scopeFile),
  }
}

function requestedKnowledge(root: string, catalog: ProductInput, value: unknown, file: string) {
  check(value !== undefined, 'Knowledge configuration is required to query a criterion')
  const config = fields(value, 'scopeFile references')
  check(label(config.scopeFile) === file, 'Knowledge scope file mismatch')
  return readKnowledgeReferences(root, catalog, config)
}

/** Select only sessions of the exact delivery and links with a sealed result before reading. */
function currentSessions(sessions: readonly SessionGrant[], delivery: Delivery) {
  return sessions.flatMap((config) => {
    const links = config.links.filter((ref) => ref.resultHash !== undefined)
    const granted = config.delivery ?? delivery
    check(
      granted.organization === delivery.organization && granted.product === delivery.product,
      'Session belongs to a different product',
    )
    const current = sameDelivery(granted, delivery)
    return current && links.length ? [{ ...config, links }] : []
  })
}

/** Credit only reviewed, sealed session bindings whose current attempts are comparison proofs. */
function sealedEvidence(input: ProductInput, criterion: Criterion) {
  const bindings = input.bindings.filter(
    (binding) => binding.kind === 'automated' && binding.sessionStep !== undefined,
  )
  const context = createEvaluationContext(input.delivery, input.observations)
  const { tests } = assessCriterion(criterion, bindings, context)
  const current = tests.filter((test) => test.credited)
  const proofs: CriterionProof[] = []
  for (const test of current) {
    for (const { run, execution } of test.attempts) {
      if (execution === 'passed' || execution === 'failed')
        proofs.push({ binding: test.id, run, outcome: execution })
    }
  }
  const states = current.flatMap((test) => test.attempts.map((attempt) => attempt.execution))
  return {
    covered: proofs.length > 0,
    execution: executionOf(states),
    inconclusiveAttempts: states.filter((state) => state === 'inconclusive').length,
    proofs,
  }
}

function foundCriterion(
  delivery: Delivery,
  criterion: Criterion,
  { view, ref }: Authorization,
  evidence: ReturnType<typeof sealedEvidence>,
) {
  return {
    schema: 1 as const,
    status: 'found' as const,
    delivery,
    criterion: criterion.id,
    revision: criterion.revision,
    layer: criterion.layer,
    authority: criterion.authority,
    knowledge: {
      item: ref.item,
      decision: ref.decision,
      digest: ref.digest,
      asOf: view.asOf,
      revision: view.revision,
    },
    ...evidence,
  }
}

interface Resolution {
  root: string
  roots: Map<string, string>
  raw: Record<string, unknown>
  catalog: ProductInput
  sessions: SessionGrant[]
}

async function currentCriterion(
  { root, roots, raw, catalog, sessions }: Resolution,
  authorized: Criterion,
) {
  const restricted = restrictCriteria(catalog, [authorized])
  const scoped = await appendParsedSessions(
    root,
    restricted,
    currentSessions(sessions, catalog.delivery),
  )
  const { input } = await refreshCatalog(root, roots, scoped, raw.inventory)
  const criterion = input.criteria.find((row) => row.id === authorized.id)
  check(criterion, 'Criterion missing after refresh')
  return { input, criterion }
}

/** Answer one reviewed criterion for the exact delivery without exporting or writing anything. */
export async function queryCriterion(
  root: string,
  mapFile: string,
  requestFile: string,
  roots: Map<string, string>,
) {
  const request = parseRequest(await readMapJson(root, requestFile))
  const raw = fields(await readMapJson(root, mapFile), catalogFields)
  const catalog = parseCatalog(raw)
  const sessions = parseSessions(raw.sessions, catalog)
  check(sameDelivery(catalog.delivery, request.delivery), 'Request delivery mismatch')
  const { view, references } = requestedKnowledge(root, catalog, raw.knowledge, request.scopeFile)
  const declared = catalog.criteria.find((row) => row.id === request.criterion)
  if (!declared) return unavailable

  const ref = references.get(declared.id)
  const authorized = ref && authorizedCriterion(view, catalog.delivery, ref, declared)
  if (!ref || !authorized) return unavailable
  check(declared.revision === request.revision, 'Criterion revision mismatch')
  const resolution = { root, roots, raw, catalog, sessions }
  const { input, criterion } = await currentCriterion(resolution, authorized)
  return foundCriterion(
    catalog.delivery,
    criterion,
    { view, ref },
    sealedEvidence(input, criterion),
  )
}
