import { join } from 'node:path'

import { readKnowledge } from '../../context/knowledge/index.js'
import { ruleStatus } from '../../context/knowledge/tickets.js'
import { requireThat as check } from '../../core/shared/assertions.js'
import type { ResolvedProduct } from '../../modules/product/types.js'
import { coverage, diagnostic, operation, recommendations } from './evidence.js'
import { resolveProduct } from './profile.js'
import {
  inputFile,
  type Locator,
  type Outcome,
  type Recorder,
  silent,
  storeFile,
  traceOf,
  Tracker,
} from './trace.js'

type Operation = ReturnType<typeof operation>

const selectors = ['ticket', 'history', 'coverage', 'playwright', 'events']
const traceFlag = '--trace'

function attempt<T>(fn: () => T) {
  try {
    return { status: 'available' as const, data: fn() }
  } catch {
    return { status: 'blocked' as const, reason: 'missing-invalid-or-out-of-scope' as const }
  }
}

function knowledge(product: ResolvedProduct, op: Operation) {
  const offered = op.sources
  const view = readKnowledge(product.home, { ...product.scope, sources: offered })
  const status = ruleStatus(view, op.reference.source)
  const confirmed = view.items.find((item) => item.id === status.current?.id)
  const used =
    confirmed && !status.conflicts.length
      ? [{ id: confirmed.id, source: confirmed.source, text: confirmed.text }]
      : []
  const proposals = view.items
    .filter((item) => item.kind === 'ticket' && !item.stale && status.proposals.includes(item.id))
    .map(({ id, text, source }) => ({ id, text, source }))
  return {
    offered,
    consulted: [...new Set(view.items.map((item) => item.source))],
    used,
    decision: used.length
      ? 'apply-reviewed-rule'
      : status.conflicts.length
        ? 'request-review'
        : 'seek-current-rule',
    proposals,
    status,
  }
}

interface SourceRead {
  evidence: Record<string, unknown>
  outcome: Outcome
  extra?: Locator[] | undefined
}

interface AreaRead extends SourceRead {
  op?: Operation | undefined
}

type Reader = (product: ResolvedProduct, op: Operation) => SourceRead

/** One reader per area. Each opens only its own staged source. */
const readers: Record<string, Reader> = {
  history(product, op) {
    const history = attempt(() => knowledge(product, op))
    const records = history.data?.consulted.length
    const conflicts = history.data?.status.conflicts.length
    return { evidence: { history }, outcome: { status: history.status, records, conflicts } }
  },
  coverage(_product, op) {
    const proof = attempt(() => coverage(op))
    const proofs = proof.data?.proofs ?? []
    return {
      evidence: { proof },
      outcome: { status: proof.status, records: proofs.length },
      extra: proofs.map((item) => inputFile(op.root, 'proofs/' + item.pointer.sha256)),
    }
  },
  playwright(_product, op) {
    const report = attempt(() => diagnostic(op))
    return {
      evidence: { report },
      outcome: { status: report.status, records: report.data?.attempts.length },
    }
  },
  events(product, op) {
    const events = attempt(() => recommendations(op, product.scope.asOf))
    const listed = events.data
      ? events.data.recommendations.length + events.data.excluded.length
      : 0
    return { evidence: { events }, outcome: { status: events.status, records: listed } }
  },
}

function gate(reason: string, outcome: Outcome['gate'], op?: Operation): AreaRead {
  return { evidence: { status: 'blocked', reason }, outcome: { gate: outcome }, op }
}

/** Permissions come first: the area's own file is located only after the grant is checked. */
function readArea(product: ResolvedProduct, area: string, recorder: Recorder): AreaRead {
  recorder.open(() => inputFile(product.root, 'operation'))
  const manifest = attempt(() => operation(product))
  if (!manifest.data) return gate('check-operation-manifest-and-scope', 'blocked')
  const op = manifest.data
  if (area !== 'history' && !op.sources.includes(area))
    return gate('source-not-granted', 'not-granted', op)
  recorder.open(() => (area === 'history' ? storeFile(product) : inputFile(op.root, area)))
  const reader = readers[area]
  check(reader, 'Unknown evidence area')
  return { ...reader(product, op), op }
}

function sourcesOf(area: string, op?: Operation) {
  if (area === 'ticket') return ['mission']
  return area === 'history' ? (op?.sources ?? []) : [area]
}

function parseArgs(args: string[]) {
  const [area, flag] = args
  const traced = args.length === 2 && flag === traceFlag
  check(
    (args.length === 1 || traced) && area !== undefined && selectors.includes(area),
    'Choose ticket, history, coverage, playwright or events',
  )
  return { area, traced }
}

function ticketRead(product: ResolvedProduct, recorder: Recorder): AreaRead {
  recorder.open(() => ({ label: 'mission.json', path: join(product.root, 'mission.json') }))
  const ticket = product.mission.ticket ?? null
  return { evidence: { ticket }, outcome: { status: 'available', records: ticket ? 1 : 0 } }
}

/**
 * Explicit read-only selector. No natural language is parsed and no executor is called.
 * `--trace` appends a separate `trace` field; it grants nothing and changes no other field.
 */
export function productData(root: string, args: string[]): unknown {
  check(process.env.QA_OPERATIONAL === '1', 'Explicit operational setup required')
  const { area, traced } = parseArgs(args)
  const product = resolveProduct(root)
  check(product && !product.scope.blind, 'Authorized non-blind product required')
  const base = {
    status: 'prepared',
    product: product.profile.id,
    delivery: product.profile.delivery,
    executionStarted: false,
  }
  const tracker = traced ? new Tracker() : undefined
  const read =
    area === 'ticket'
      ? ticketRead(product, tracker ?? silent)
      : readArea(product, area, tracker ?? silent)
  const result =
    area === 'ticket' ? { ...base, ...read.evidence } : { ...base, evidence: read.evidence }
  if (!tracker) return result
  const { op, outcome, extra } = read
  const returned = area === 'ticket' ? read.evidence.ticket : read.evidence
  const sources = sourcesOf(area, op)
  const trace = traceOf(tracker, {
    area,
    product,
    sources,
    outcome,
    returned,
    operation: op,
    extra,
  })
  return { ...result, trace }
}
