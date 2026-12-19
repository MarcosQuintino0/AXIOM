import { lstatSync } from 'node:fs'
import { join } from 'node:path'

import { storeLocation } from '../../context/knowledge/paths.js'
import { digest } from '../../core/shared/hash.js'
import type { ResolvedProduct } from '../../modules/product/types.js'

/** Availability of the source behind one local query, as seen by the operator. */
export type Availability =
  'available' | 'missing' | 'empty' | 'conflict' | 'error' | 'blocked' | 'not-granted'

/** One local file a query opens, labelled without its absolute location. */
export interface Locator {
  label: string
  path?: string
}

interface FileState {
  label: string
  bytes: number | null
  modified: number | null
  unreadable?: true
}

/** What the query concluded, without the evidence itself. */
export interface Outcome {
  status?: string | undefined
  records?: number | undefined
  conflicts?: number | undefined
  gate?: 'blocked' | 'not-granted' | undefined
}

/** Receives each file right before a query opens it. */
export interface Recorder {
  open(file: () => Locator): void
}

/** Default recorder: no metadata is collected and no file is touched. */
export const silent: Recorder = { open: () => undefined }

/** Staged operator file under the mission `inputs/` folder. */
export function inputFile(root: string, name: string): Locator {
  return { label: 'inputs/' + name + '.json', path: join(root, 'inputs', name + '.json') }
}

/** The private knowledge store, located read-only and never created. */
export function storeFile(product: ResolvedProduct): Locator {
  try {
    return {
      label: 'knowledge-store',
      path: storeLocation(product.home, product.scope, false).file,
    }
  } catch {
    return { label: 'knowledge-store' }
  }
}

function statOf(path: string) {
  try {
    return lstatSync(path, { throwIfNoEntry: false })
  } catch {
    return null
  }
}

function stateOf({ label, path }: Locator): FileState {
  const entry = path === undefined ? null : statOf(path)
  if (entry === null) return { label, bytes: null, modified: null, unreadable: true }
  if (!entry?.isFile()) return { label, bytes: null, modified: null }
  return { label, bytes: entry.size, modified: entry.mtimeMs }
}

/** Metadata-only snapshots (size and modification time); file contents are never reread. */
export class Tracker implements Recorder {
  readonly files: Locator[] = []
  readonly before: FileState[] = []

  open(file: () => Locator) {
    const located = file()
    this.files.push(located)
    this.before.push(stateOf(located))
  }
}

/** Unreadable, absent and empty files come first: a gate never hides what the operator lacks. */
export function availability(primary: FileState | undefined, outcome: Outcome): Availability {
  if (primary?.unreadable) return 'error'
  if (primary?.bytes === null) return 'missing'
  if (primary?.bytes === 0) return 'empty'
  if (outcome.gate) return outcome.gate
  if (outcome.status !== 'available') return 'error'
  if (outcome.conflicts) return 'conflict'
  return outcome.records === 0 ? 'empty' : 'available'
}

/** Identity of the consulted state for one area. */
export interface TraceInput {
  area: string
  product: ResolvedProduct
  sources: string[]
  outcome: Outcome
  returned: unknown
  operation?: { reference: { source: string; revision: string }; run: string } | undefined
  extra?: Locator[] | undefined
}

function same(before: FileState[], after: FileState[]) {
  return JSON.stringify(before) === JSON.stringify(after)
}

/**
 * Build the optional trace of one local query. The ID depends only on the consulted state,
 * so resending the same query yields the same ID and nothing is recorded anywhere.
 */
export function traceOf(tracker: Tracker, input: TraceInput) {
  const { area, product, operation: op } = input
  const after = tracker.files.map(stateOf)
  const extra = (input.extra ?? []).map(stateOf)
  const files = [...after, ...extra].map(({ label, bytes }) => ({ label, bytes }))
  const record = {
    schema: 1,
    area,
    sources: input.sources,
    delivery: product.profile.delivery.version,
    criterion: op?.reference.source ?? null,
    revision: op?.reference.revision ?? null,
    moment: product.scope.asOf,
    attempt: op?.run ?? null,
    availability: availability(tracker.before[tracker.before.length - 1], input.outcome),
    access: { kind: 'local-file', corporate: false },
    files,
    context: {
      readBytes: files.reduce((sum, file) => sum + (file.bytes ?? 0), 0),
      returnedBytes: Buffer.byteLength(JSON.stringify(input.returned)),
      usedBytes: null,
    },
    unchanged: same(tracker.before, after),
  }
  return {
    id: digest(
      JSON.stringify([
        product.profile.id,
        product.profile.delivery,
        record,
        after,
        extra,
        input.returned,
      ]),
    ),
    ...record,
  }
}
