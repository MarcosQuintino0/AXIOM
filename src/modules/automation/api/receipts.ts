import { requireThat as check } from '../../../core/shared/assertions.js'
import { digest } from '../../../core/shared/hash.js'
import { sameDelivery } from '../../product-map/engine/delivery.js'
import { readMapJson } from '../../product-map/files.js'
import {
  entries,
  fields,
  label,
  parseDelivery,
  runLabel,
  unique,
} from '../../product-map/validation.js'
import { deliveryIdentity } from '../delivery.js'
import { strictJson } from '../json.js'
import type { parseScope } from '../review.js'
import { dataAttemptKey } from './data/attempt.js'
import { isReservation } from './data/snapshot.js'
import { isLabel } from './data/validation.js'

type Scope = ReturnType<typeof parseScope>

function requiredAttempts(scope: Scope) {
  return new Set(
    scope.required.flatMap((row) => {
      check(row.layer === 'backend', 'The API cleanup gate requires a backend scope')
      if (row.dataMode === 'read') return []
      return row.runs.map((run) =>
        JSON.stringify([row.id, row.revision, row.binding, row.testRevision, run]),
      )
    }),
  )
}

function parseLink(value: unknown) {
  const row = fields(
    value,
    'criterion revision binding testRevision run caseId attempt receipt sha256',
  )
  const binding = label(row.binding)
  const testRevision = label(row.testRevision)
  const run = runLabel(row.run)
  const id = JSON.stringify([label(row.criterion), label(row.revision), binding, testRevision, run])
  return {
    id,
    binding,
    testRevision,
    run,
    caseId: label(row.caseId),
    attempt: label(row.attempt),
    receipt: label(row.receipt),
    sha256: label(row.sha256),
  }
}

function checkResources(input: unknown) {
  const resources = entries(input, (value) => {
    const row = fields(value, 'key id reference stage')
    check(row.id === null || isLabel(row.id), 'Invalid resource identifier')
    check(isLabel(row.reference), 'Invalid resource reference')
    check(row.stage === 'undone' || row.stage === 'planned', 'Resource not restored')
    return { id: label(row.key), stage: row.stage }
  })
  unique(resources, 'cleanup resource')
  check(
    resources.some((resource) => resource.stage === 'undone'),
    'No observed write in cleanup receipt',
  )
}

/** Verify a final cleanup receipt before reconciliation or private summarization. */
export function verifyReceipt(value: unknown) {
  const raw = fields(
    value,
    'schema reservation target area identity state reason recovered resources settlement observation abandonment',
  )
  check(raw.schema === 1 && isReservation(raw.reservation), 'Invalid cleanup receipt')
  check(
    raw.reason === null && (raw.state === 'clean' || raw.state === 'recovered'),
    'Unresolved cleanup',
  )
  check(raw.recovered === (raw.state === 'recovered'), 'Inconsistent recovery status')
  check(
    raw.abandonment === null || (raw.recovered && isLabel(raw.abandonment)),
    'Expected recovery evidence',
  )
  check(isLabel(raw.observation) && isLabel(raw.settlement), 'Missing independent cleanup evidence')
  check(isLabel(raw.area), 'Missing cleanup area')
  checkResources(raw.resources)
  const identity = fields(raw.identity, 'mission suite worker case attempt')
  check(
    isLabel(identity.worker) && isLabel(identity.case) && isLabel(identity.attempt),
    'Missing execution identity',
  )
  return { reservation: raw.reservation, identity, target: raw.target, state: raw.state }
}

async function readReceipt(root: string, link: ReturnType<typeof parseLink>) {
  const data = await readMapJson(root, link.receipt, (text) => {
    check(digest(text) === link.sha256, 'Cleanup receipt hash mismatch')
    return strictJson(text)
  })
  return verifyReceipt(data)
}

type Origin = {
  binding: string
  testRevision: string
  run: string
  caseId: string
  project: string
}
function matchOrigins(origins: Origin[], links: ReturnType<typeof parseLink>[], suite: string) {
  const observed = new Set(
    origins.map((o) => JSON.stringify([o.binding, o.testRevision, o.run, o.caseId, o.project])),
  )
  const matches = links.every((row) =>
    observed.has(JSON.stringify([row.binding, row.testRevision, row.run, row.caseId, suite])),
  )
  check(
    origins.length === links.length && matches,
    'Cleanup does not match captured case and project',
  )
}

function writingOrigins(scope: Scope, origins: Origin[]) {
  const expected = new Map<string, boolean>()
  for (const row of scope.required) {
    for (const run of row.runs) {
      const key = JSON.stringify([row.binding, row.testRevision, run])
      check(!expected.has(key), 'Duplicate execution in cleanup scope')
      expected.set(key, row.dataMode !== 'read')
    }
  }
  const writes = origins.filter(({ binding, testRevision, run }) => {
    const key = JSON.stringify([binding, testRevision, run])
    const selected = expected.get(key)
    check(selected !== undefined, 'Unplanned attempt in cleanup scope')
    expected.delete(key)
    return selected
  })
  check(!expected.size, 'Missing attempts in cleanup scope')
  return writes
}

function cleanupInputs(input: unknown, scope: Scope, origins: Origin[]) {
  const raw = fields(input, 'schema delivery mission suite target reviewer links')
  check(
    raw.schema === 1 && sameDelivery(scope.delivery, parseDelivery(raw.delivery)),
    'Cleanup delivery mismatch',
  )
  const reviewer = label(raw.reviewer)
  check(isLabel(raw.mission) && isLabel(raw.suite) && isLabel(raw.target), 'Invalid cleanup scope')
  const required = requiredAttempts(scope)
  const links = entries(raw.links, parseLink)
  unique(links, 'cleanup link')
  check(required.size > 0, 'A cleanup gate requires a write')
  matchOrigins(writingOrigins(scope, origins), links, raw.suite)
  check(
    links.length === required.size && links.every((item) => required.has(item.id)),
    'Cleanup scope mismatch',
  )
  return { raw, reviewer, links }
}

/** Reconcile an independently reviewed receipt index against every mandatory backend attempt. */
export async function reconcileCleanup(
  root: string,
  scope: Scope,
  input: unknown,
  origins: Origin[],
) {
  const { raw, reviewer, links } = cleanupInputs(input, scope, origins)
  const delivery = deliveryIdentity(scope.delivery).token
  const reservations = new Set<string>()
  const attempts = new Map<string, string>()
  let recovered = 0
  for (const link of links) {
    const expectedAttempt = dataAttemptKey({ ...link, delivery })
    check(link.attempt === expectedAttempt, 'Cleanup does not identify this runner attempt')
    const reference = JSON.stringify([link.receipt, link.sha256])
    const prior = attempts.get(expectedAttempt)
    if (prior) {
      check(prior === reference, 'Different cleanup receipts for one native attempt')
      continue
    }
    const receipt = await readReceipt(root, link)
    const { identity, reservation } = receipt
    check(
      identity.suite === raw.suite &&
        identity.mission === raw.mission &&
        raw.target === receipt.target,
      'Cleanup scope identity mismatch',
    )
    check(
      identity.case === link.caseId && identity.attempt === link.attempt,
      'Cleanup attempt mismatch',
    )
    check(!reservations.has(reservation), 'Reused cleanup proof')
    reservations.add(reservation)
    attempts.set(expectedAttempt, reference)
    if (receipt.state === 'recovered') recovered++
  }
  return { matched: true, checked: attempts.size, bindings: links.length, recovered, reviewer }
}
