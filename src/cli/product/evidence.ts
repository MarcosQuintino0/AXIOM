import { existsSync } from 'node:fs'
import { join } from 'node:path'

import { readInput } from '../../context/knowledge/paths.js'
import { importSprints } from '../../context/knowledge/sprints.js'
import { day, identifier, identifiers, object } from '../../context/knowledge/validation.js'
import { requireThat as check } from '../../core/shared/assertions.js'
import { resolveCoverage } from '../../modules/automation/diagnostics/coverage.js'
import { requireCoverageLedger } from '../../modules/automation/diagnostics/coverage-validation.js'
import { diagnoseForensics } from '../../modules/automation/diagnostics/forensics.js'
import { scopeKey } from '../../modules/automation/diagnostics/identity.js'
import { normalizePlaywright } from '../../modules/automation/diagnostics/playwright.js'
import { requireForensicsInput } from '../../modules/automation/diagnostics/validation.js'
import { strictJson } from '../../modules/automation/json.js'
import { recommendEvents } from '../../modules/product/events.js'
import type { ResolvedProduct } from '../../modules/product/types.js'
import { sameDelivery } from '../../modules/product-map/engine/delivery.js'
import { parseDelivery } from '../../modules/product-map/validation.js'
import { resolveProduct } from './profile.js'

const limit = 4 * 1024 * 1024

/** Operator-staged data, never a path or instruction taken from a ticket. */
function staged(root: string, name: string) {
  return strictJson(readInput(root, 'inputs/' + name + '.json', limit))
}

/** A local manifest cannot extend the operator's product, version or source grants. */
export function operation(product: ResolvedProduct) {
  const raw = object(staged(product.root, 'operation'), [
    'schema',
    'delivery',
    'source',
    'revision',
    'run',
    'testRevision',
    'project',
    'sources',
    'previous',
  ])
  const { source, revision, run, testRevision, project, previous } = raw
  const delivery = product.profile.delivery
  check(
    raw.schema === 1 && sameDelivery(parseDelivery(raw.delivery), delivery),
    'Operational delivery mismatch',
  )
  check(
    identifier(source) &&
      identifier(revision) &&
      identifier(run) &&
      identifier(testRevision) &&
      identifier(project),
    'Invalid operation identity',
  )
  check(
    previous === undefined || (identifier(previous) && previous !== delivery.version),
    'Invalid previous version',
  )
  const sources = identifiers(raw.sources)
  check(
    sources.every((s) => product.scope.sources.includes(s)),
    'Source outside operation',
  )
  const { organization, product: name, profile, environment, version } = delivery
  const scope = { organization, product: name, profile, environment, project, testRevision }
  return {
    sources,
    scope,
    reference: { source, revision },
    run,
    previous,
    version,
    root: product.root,
  }
}
type Operation = ReturnType<typeof operation>

/** Bind both roles to the selected criterion and deliveries. Missing bytes carry no credit. */
export function coverage(op: Operation) {
  const value = staged(op.root, 'coverage')
  requireCoverageLedger(value)
  const { scope, criterion } = value.link
  check(
    scopeKey(scope) === scopeKey(op.scope) &&
      criterion.source === op.reference.source &&
      criterion.revision === op.reference.revision,
    'Foreign coverage',
  )
  check(value.proofs.length <= 50, 'Too many proofs')
  const store = new Map<string, string>()
  for (const pointer of value.proofs) {
    const path = 'inputs/proofs/' + pointer.sha256 + '.json'
    if (!existsSync(join(op.root, path))) continue
    const raw = readInput(op.root, path, limit)
    const manifest = strictJson(raw)
    requireForensicsInput(manifest)
    const expected = pointer.role === 'corrected' ? op.version : op.previous
    check(
      manifest.batch.delivery === expected && scopeKey(manifest.batch.scope) === scopeKey(scope),
      'Proof delivery mismatch',
    )
    store.set(pointer.sha256, raw)
  }
  return resolveCoverage(value, store)
}

/** Only local Playwright evidence is attributed to this operation. */
export function diagnostic(op: Operation) {
  const { scope, run, version, reference } = op
  const input = normalizePlaywright(staged(op.root, 'playwright'), {
    organization: scope.organization,
    product: scope.product,
    run,
    version,
    reference,
  })
  check(
    scopeKey(input.batch.scope) === scopeKey(scope) && input.batch.delivery === version,
    'Foreign attempt',
  )
  return diagnoseForensics(input)
}

/** Replay a fixed inbox as a projection, with no queue and no writes. */
export function recommendations(op: Operation, asOf: string): ReturnType<typeof recommendEvents> {
  const envelope = object(staged(op.root, 'events'), ['organization', 'expires', 'events'])
  check(
    envelope.organization === op.scope.organization && day(envelope.expires) > asOf,
    'Invalid or expired inbox',
  )
  return recommendEvents(envelope.events, { product: op.scope.product, version: op.version })
}

/** Explicit local sync. A natural-language request never reaches this writer. */
export function syncSprints(root: string) {
  const product = resolveProduct(root)
  check(
    product?.profile.access === 'record' && !product.scope.blind && !product.mission.blind,
    'Recording not allowed',
  )
  const op = operation(product)
  check(op.sources.includes('sprints'), 'Sprints access required')
  const data = existsSync(join(product.root, 'inputs/sprints.json'))
    ? staged(product.root, 'sprints')
    : undefined
  return importSprints(product.home, product.scope, 'sprints', data).log
}
