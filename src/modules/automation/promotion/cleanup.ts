import { readMapJson } from '../../product-map/files.js'
import { entries, fields, parseDelivery } from '../../product-map/validation.js'
import { reconcileCleanup } from '../api/receipts.js'
import { strictJson } from '../json.js'
import type { parseScope } from '../review.js'
import type { Contrasts } from './contrast.js'
import { type Inputs, readOptional } from './inputs.js'
import type { reasonLog } from './reasons.js'

type Scope = ReturnType<typeof parseScope>
type Add = ReturnType<typeof reasonLog>['add']

// A malformed index is invalid input; only its receipts and coverage are judged as evidence.
function indexedLinks(value: unknown) {
  const raw = fields(value, 'schema delivery mission suite target reviewer links')
  parseDelivery(raw.delivery)
  return entries(raw.links, (link) =>
    fields(link, 'criterion revision binding testRevision run caseId attempt receipt sha256'),
  )
}

// A receipt is evidence of a write, even when the plan and the scope agree on a read.
function reportUndeclared(scope: Scope, links: ReturnType<typeof indexedLinks>, add: Add) {
  const matched = links.map((link) =>
    scope.required.filter((row) => row.id === link.criterion || row.binding === link.binding),
  )
  const undeclared = matched.flat().filter((row) => row.dataMode === 'read')
  if (undeclared.length)
    add(
      'write-declared-as-read',
      undeclared.map((row) => row.id),
    )
  if (matched.some((rows) => !rows.length))
    add(
      'cleanup-refused',
      scope.required.map((row) => row.id),
      'A receipt names no criterion or binding of this scope',
    )
}

function reportMissing(scope: Scope, requested: boolean, writes: string[], add: Add) {
  // An absent file that was asked for may hide a write, so no criterion can be trusted.
  const unproven = requested ? scope.required.map((row) => row.id) : writes
  if (unproven.length) add('cleanup-missing', unproven)
}

/** Require receipts for backend writes and ask for human review of web writes. */
export async function assessCleanup(
  root: string,
  { scope, cleanupPath: path }: Inputs,
  contrasts: Contrasts,
  add: Add,
) {
  const web = scope.required.filter((row) => row.layer === 'frontend')
  const webWrites = web.filter((row) => row.dataMode === 'write').map((row) => row.id)
  if (webWrites.length) add('web-cleanup-review', webWrites)
  const backend = scope.required.filter((row) => row.layer === 'backend')
  const writes = backend.filter((row) => row.dataMode !== 'read').map((row) => row.id)
  const data = path ? await readOptional(() => readMapJson(root, path, strictJson)) : undefined
  if (data === undefined) {
    reportMissing(scope, Boolean(path), writes, add)
    return null
  }
  reportUndeclared(scope, indexedLinks(data), add)
  if (!writes.length) return null
  // Receipts are matched to captured attempts, so a missing contrast is not a receipt defect.
  if (!backend.every(contrasts.covers)) {
    add('cleanup-unverified', writes)
    return null
  }
  const webBindings = new Set(web.map((row) => row.binding))
  const origins = contrasts.origins.filter(({ binding }) => !webBindings.has(binding))
  try {
    return await reconcileCleanup(root, { ...scope, required: backend }, data, origins)
  } catch (error) {
    if (!(error instanceof Error)) throw error
    add('cleanup-refused', writes, 'code' in error ? 'Unreadable cleanup receipt' : error.message)
    return null
  }
}
