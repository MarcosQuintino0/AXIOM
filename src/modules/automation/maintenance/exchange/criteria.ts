import type { KnowledgeRecord, KnowledgeView } from '../../../../context/knowledge/index.js'
import type { MaintenanceContext } from '../model.js'
import { compareText } from '../view.js'
import type { CriterionLink, CriterionState, CriterionView } from './model.js'

function stateOf(
  revision: string,
  link: CriterionLink,
  record: KnowledgeRecord,
  view: KnowledgeView,
): CriterionState {
  if (record.stale) return 'unavailable'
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
