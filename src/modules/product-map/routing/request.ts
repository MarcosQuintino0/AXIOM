import { requireThat as check } from '../../../core/shared/assertions.js'
import { sameDelivery } from '../engine/delivery.js'
import { readMapJson, relativeSource } from '../files.js'
import { parseRequest } from '../query.js'
import { fields, label } from '../validation.js'
import type { RoutingManifest } from './manifest.js'

/** Validated criterion request plus the optional routing selectors. */
export interface RoutingRequest {
  criterion: ReturnType<typeof parseRequest>
  catalog?: string
  limit: number
  /** Opt-in direct read of the selected catalog when the index is absent; never set without one. */
  directIfMissing?: true
}

function directOptIn(value: unknown, catalog: string | undefined) {
  if (value === undefined) return false
  check(typeof value === 'boolean', 'Expected directIfMissing to be a boolean')
  check(!value || catalog !== undefined, 'Direct lookup requires an exact granted catalog')
  return value
}

function proofLimit(value: unknown) {
  if (value === undefined) return 10
  check(
    typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= 100,
    'Expected a proof limit from 1 to 100',
  )
  return value
}

/** Parse a closed lookup request and require it to stay inside the manifest grant. */
function parseRoutingRequest(value: unknown, manifest: RoutingManifest): RoutingRequest {
  const raw = fields(
    value,
    'schema blind delivery criterion revision scopeFile catalog limit directIfMissing',
  )
  const { catalog, limit, directIfMissing, ...rest } = raw
  const criterion = parseRequest(rest)
  check(criterion.scopeFile === manifest.scopeFile, 'Knowledge scope file mismatch')
  check(sameDelivery(criterion.delivery, manifest.delivery), 'Request delivery mismatch')
  const selected = catalog === undefined ? undefined : label(catalog, 64)
  check(
    selected === undefined || manifest.catalogs.some((grant) => grant.id === selected),
    'Requested catalog is not granted by the manifest',
  )
  const direct = directOptIn(directIfMissing, selected)
  return {
    criterion,
    limit: proofLimit(limit),
    ...(selected !== undefined && { catalog: selected }),
    ...(direct && { directIfMissing: true as const }),
  }
}

/** Read and validate the lookup request before any private store is opened. */
export async function readRoutingRequest(root: string, file: string, manifest: RoutingManifest) {
  return parseRoutingRequest(await readMapJson(root, relativeSource(file)), manifest)
}
