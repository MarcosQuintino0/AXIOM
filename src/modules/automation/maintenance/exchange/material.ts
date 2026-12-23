import { type CatalogSource, selectProduct } from '../../../../context/knowledge/catalog.js'
import { digest } from '../../../../core/shared/hash.js'
import type { ExchangeContext, Material, Proposal, ProposalKind } from './model.js'

/** Below the 256 KiB that the onboarding accepts for one input file. */
const MAX_FILE_BYTES = 240 * 1024
const MAX_RECORDS = 1000
const KINDS: ProposalKind[] = ['test', 'evidence']

/** Take proposals in order until one of them would exceed a limit. */
function withinLimits(proposals: Proposal[]) {
  const bytes = { test: 0, evidence: 0 }
  const selected: Proposal[] = []
  for (const proposal of proposals.slice(0, MAX_RECORDS)) {
    const { kind } = proposal.tag
    bytes[kind] += Buffer.byteLength(proposal.text + '\n')
    if (bytes[kind] > MAX_FILE_BYTES) break
    selected.push(proposal)
  }
  return selected
}

/** Name new sources after their content, so that no exchange replaces an earlier one. */
function inputs(prefix: string, selected: Proposal[]) {
  const batch = digest(JSON.stringify(selected.map(({ text }) => text))).slice(0, 12)
  const component = prefix + '.' + batch
  return KINDS.flatMap((kind) => {
    const lines = selected.filter(({ tag }) => tag.kind === kind).map(({ text }) => text + '\n')
    if (!lines.length) return []
    const content = lines.join('')
    const path = `inputs/${prefix}/${batch}-${kind}.txt`
    return {
      file: { path, content, sha256: digest(content), records: lines.length },
      source: { id: component + '.' + kind, component, revision: batch, kind, path },
    }
  })
}

/** Pass the entries through the real catalog contract, so that an incompatible one fails here. */
function accepted({ view }: ExchangeContext, sources: CatalogSource[]) {
  const { organization, product, version, asOf } = view
  const ids = sources.map(({ id }) => id)
  const scope = { organization, product, version, asOf, sources: ids, blind: false }
  const entry = { organization, product, version, name: product, sources }
  return selectProduct(scope, { products: [entry] }).selected
}

function withoutFiles(status: 'blocked' | 'empty', reason: string | null): Material {
  return { status, reason, files: [], catalogSources: [], missingGrants: [], remaining: 0 }
}

/**
 * Prepare the input files and catalog entries of the proposals that the collection does not have.
 * Nothing is written. A revoked source of the same prefix blocks the whole material.
 */
export function buildMaterial(context: ExchangeContext, proposals: Proposal[]): Material {
  const fresh = proposals.filter(({ state }) => state !== 'known')
  if (!fresh.length) return withoutFiles('empty', null)
  const prefix = context.request.source
  if (context.revoked.some((source) => source.startsWith(prefix + '.')))
    return withoutFiles('blocked', 'revoked-source')
  const selected = withinLimits(fresh)
  const entries = inputs(prefix, selected)
  const catalogSources = accepted(
    context,
    entries.map(({ source }) => source),
  )
  const { excluded, items } = context.view
  const granted = new Set([...excluded, ...items.map(({ source }) => source)])
  return {
    status: 'preview-required',
    reason: null,
    files: entries.map(({ file }) => file),
    catalogSources,
    missingGrants: catalogSources.map(({ id }) => id).filter((id) => !granted.has(id)),
    remaining: fresh.length - selected.length,
  }
}
