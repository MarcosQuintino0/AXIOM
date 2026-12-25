import { hiddenBlockOf, refutationsOf } from '../../../../context/knowledge/authority.js'
import type { KnowledgeRecord, KnowledgeView } from '../../../../context/knowledge/index.js'
import { judgedParents } from '../../../../context/knowledge/review-target.js'
import type { MaintenanceContext } from '../model.js'
import { compareText } from '../view.js'
import type { CriterionLink, CriterionState, CriterionView } from './model.js'
import { parseTag } from './tag.js'

type Challenge = Extract<CriterionState, 'conflict' | 'unavailable'>
type ChallengeOf = (record: KnowledgeRecord) => Challenge | null

const prepared = new WeakMap<KnowledgeView, ChallengeOf>()

/** Divergence records that the decision judges, never those that only ground its verdict. */
export function examinedDivergences(
  decision: KnowledgeRecord,
  records: ReadonlyMap<string, KnowledgeRecord>,
): string[] {
  return judgedParents(decision).filter((id) => {
    const record = records.get(id)
    const tag = record && parseTag(record.text)
    return tag?.nature === 'divergence' && tag.kind === record?.kind
  })
}

/**
 * Look up what prevents a record from supporting a verdict: `conflict` for a current refutation of
 * it or of its lineage, `unavailable` for a block that cannot be cited. Each view is indexed once,
 * so it must not be modified afterwards.
 */
export function challengeOf(view: KnowledgeView): ChallengeOf {
  const known = prepared.get(view)
  if (known) return known
  const refutations = refutationsOf(view)
  const hidden = hiddenBlockOf(view)
  const lookup: ChallengeOf = (record) => {
    if (refutations(record).direct.length) return 'conflict'
    return hidden(record) ? 'unavailable' : null
  }
  prepared.set(view, lookup)
  return lookup
}

function stateOf(
  revision: string,
  link: CriterionLink,
  record: KnowledgeRecord,
  view: KnowledgeView,
): CriterionState {
  if (record.stale) return 'unavailable'
  // Checked before the link, so that no requirement is revised to follow a refuted rule.
  const challenge = record.kind === 'rule' ? challengeOf(view)(record) : null
  if (challenge) return challenge
  if (link.revision !== revision || link.digest !== record.digest) return 'changed'
  if (view.conflicts.some(({ ids }) => ids.includes(record.id))) return 'conflict'
  return record.kind === 'rule' ? 'linked' : 'not-a-rule'
}

/**
 * Decide whether the reviewed link of one suite rule still holds in the authorized view. Only
 * `linked` supports the criterion. The record is cited by location and digest, never by its text.
 */
export function assessCriterion(
  rule: { code: string; revision: string },
  link: CriterionLink | undefined,
  view: KnowledgeView,
): CriterionView {
  const base = { rule: rule.code, revision: rule.revision }
  if (!link) return { ...base, state: 'unlinked', record: null }
  const record = view.items.find(({ id }) => id === link.record)
  if (!record) return { ...base, state: 'unavailable', record: null }
  const { id, digest, source, origin, line } = record
  return {
    ...base,
    state: stateOf(rule.revision, link, record, view),
    record: { id, digest, source, origin, line },
  }
}

/** Assess every rule of the suite catalog, ordered by rule code. */
export function assessCriteria(
  maintenance: MaintenanceContext,
  links: CriterionLink[],
  view: KnowledgeView,
): ReadonlyMap<string, CriterionView> {
  const byRule = new Map(links.map((link) => [link.rule, link]))
  const rules = [...maintenance.catalog.rules].sort((left, right) =>
    compareText(left.code, right.code),
  )
  return new Map(
    rules.map(({ code, source }) => [
      code,
      assessCriterion({ code, revision: source.revision }, byRule.get(code), view),
    ]),
  )
}
