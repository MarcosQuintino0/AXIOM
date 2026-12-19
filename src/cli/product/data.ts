import { readKnowledge } from '../../context/knowledge/index.js'
import { ruleStatus } from '../../context/knowledge/tickets.js'
import { requireThat as check } from '../../core/shared/assertions.js'
import type { ResolvedProduct } from '../../modules/product/types.js'
import { coverage, diagnostic, operation, recommendations } from './evidence.js'
import { resolveProduct } from './profile.js'

type Operation = ReturnType<typeof operation>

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

function readArea(product: ResolvedProduct, area: string) {
  const manifest = attempt(() => operation(product))
  if (!manifest.data) return { status: 'blocked', reason: 'check-operation-manifest-and-scope' }
  const op = manifest.data
  if (area === 'history') return { history: attempt(() => knowledge(product, op)) }
  if (!op.sources.includes(area)) return { status: 'blocked', reason: 'source-not-granted' }
  if (area === 'coverage') return { proof: attempt(() => coverage(op)) }
  if (area === 'playwright') return { report: attempt(() => diagnostic(op)) }
  return { events: attempt(() => recommendations(op, product.scope.asOf)) }
}

/** Explicit read-only selector. No natural language is parsed and no executor is called. */
export function productData(root: string, args: string[]): unknown {
  const area = args[0]
  check(process.env.QA_OPERATIONAL === '1', 'Explicit operational setup required')
  check(
    args.length === 1 &&
      area &&
      ['ticket', 'history', 'coverage', 'playwright', 'events'].includes(area),
    'Choose ticket, history, coverage, playwright or events',
  )
  const product = resolveProduct(root)
  check(product && !product.scope.blind, 'Authorized non-blind product required')
  const base = {
    status: 'prepared',
    product: product.profile.id,
    delivery: product.profile.delivery,
    executionStarted: false,
  }
  if (area === 'ticket') return { ...base, ticket: product.mission.ticket ?? null }
  return { ...base, evidence: readArea(product, area) }
}
