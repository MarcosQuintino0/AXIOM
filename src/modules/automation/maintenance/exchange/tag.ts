import type { KnowledgeView } from '../../../../context/knowledge/index.js'
import { digest } from '../../../../core/shared/hash.js'
import { placeKey } from '../compare/pairing.js'
import type { Requirement } from '../model.js'
import type { ExchangeContext, Nature, PreviousRecord, ProposalKind, Tag } from './model.js'

type Identity = Pick<KnowledgeView, 'organization' | 'product' | 'version'>

const TAG = /^\[aex:([a-f0-9]{16}):([a-f0-9]{8}):(test|evidence):(control|divergence)\] /u

/** Identify a proposal by product, version, criterion, effect and revision, never by its values. */
export function tagOf(
  { organization, product, version }: Identity,
  requirement: Requirement,
  kind: ProposalKind,
  nature: Nature,
): Tag {
  const place = [placeKey(requirement), requirement.entity ?? null]
  const effect = digest(JSON.stringify([organization, product, version, ...place])).slice(0, 16)
  const revision = digest(JSON.stringify([effect, requirement.revision])).slice(0, 8)
  return { effect, revision, kind, nature }
}

/** Stable key for one revision and kind of observation. */
export function proposalId({ effect, revision, kind, nature }: Tag) {
  return ['aex', effect, revision, kind, nature].join(':')
}

/** Start a collection line. It never begins with `@claim`, so it cannot declare a rule value. */
export function tagText(tag: Tag) {
  return '[' + proposalId(tag) + '] '
}

/** Read only the marker at the start of a previously exported observation. */
export function parseTag(text: string): Tag | null {
  const [, effect, revision, kind, nature] = TAG.exec(text) ?? []
  if (!effect || !revision) return null
  return {
    effect,
    revision,
    kind: kind === 'test' ? 'test' : 'evidence',
    nature: nature === 'control' ? 'control' : 'divergence',
  }
}

/** Records of earlier exchanges. A tag counts only in a source of this exchange and in its kind. */
export function previousRecords({ request, view }: ExchangeContext): PreviousRecord[] {
  return view.items.flatMap((item) => {
    const tag = parseTag(item.text)
    if (!tag || item.kind !== tag.kind || !item.source.startsWith(request.source + '.')) return []
    const { id, digest: fingerprint, source, stale } = item
    return [{ tag, record: id, digest: fingerprint, source, stale }]
  })
}
