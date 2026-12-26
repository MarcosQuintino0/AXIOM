import type { Authority, Execution, Layer, MapRow, MapTest } from '../../contracts/product-map.js'
import { hasApprovedAuthority } from './engine/verification.js'
import type { KnowledgeAuthorityReference } from './evidence/knowledge.js'

/** A sealed QA session step, or a reviewed binding whose result came from an external report. */
type EvidenceOrigin = 'session' | 'external' | 'manual-session' | 'manual-external'

/**
 * A clue below the relevance cutoff. `matchedTerms` counts request terms found literally, even as
 * one end of a joined word. `via` names a direct match in the same module and area, when one exists.
 */
export interface WeakMatch {
  match: 'weak'
  matchedTerms: number
  via?: string
}

/** A direct match shares terms with the request. An associated one shares only its knowledge rule. */
type WorkMatch =
  { match: 'direct'; matchedTerms: number } | { match: 'associated'; via: string } | WeakMatch

/**
 * Existing work on one criterion, as the product map reports it. Coverage and execution belong to
 * this criterion and layer only: an associated API check says nothing about the screen.
 */
export type WorkRow = WorkMatch & {
  id: string
  revision: string
  layer: Layer
  module: string
  area: string
  operation?: string
  mode: MapRow['mode']
  authority: Authority
  covered: boolean
  execution: Execution
  /** Origins of the bindings credited as coverage; empty when not covered. */
  coverageFrom: EvidenceOrigin[]
  /** Origins of the bindings that determine `execution`; empty when never run. */
  executionFrom: EvidenceOrigin[]
  knowledge: KnowledgeAuthorityReference | null
  /**
   * Confirm approved work with `product-map criterion`. Any other authority needs review first. A
   * weak match must first be judged relevant to the request, whatever its authority.
   */
  next: 'query-criterion' | 'review-authority' | 'review-match'
}

export interface LinkedRow {
  row: MapRow
  knowledge: KnowledgeAuthorityReference
  /** Identity of the exact rule statement cited by the criterion. */
  rule: string
}

export interface RelevantRow {
  entry: LinkedRow
  relation: WorkMatch
}

function originsOf(tests: readonly MapTest[], bindings: ReadonlyMap<string, EvidenceOrigin>) {
  const origins = tests.map(({ id }) => bindings.get(id) ?? 'external')
  return [...new Set(origins)].sort()
}

function decisiveTests({ execution, tests }: MapRow) {
  if (execution === 'not-run') return []
  const states: Execution[] =
    execution === 'unstable' ? ['passed', 'failed', 'unstable'] : [execution]
  return tests.filter((test) => states.includes(test.execution))
}

function nextStep({ entry, relation }: RelevantRow): WorkRow['next'] {
  if (relation.match === 'weak') return 'review-match'
  return hasApprovedAuthority(entry.row) ? 'query-criterion' : 'review-authority'
}

/** Select every public field by name; statements, sources, reviewers and tests stay private. */
export function workRow(item: RelevantRow, bindings: ReadonlyMap<string, EvidenceOrigin>): WorkRow {
  const { row, knowledge } = item.entry
  return {
    id: row.id,
    revision: row.revision,
    layer: row.layer,
    module: row.module,
    area: row.area,
    ...(row.operation !== undefined && { operation: row.operation }),
    ...item.relation,
    mode: row.mode,
    authority: row.authority,
    covered: row.covered,
    execution: row.execution,
    coverageFrom: originsOf(
      row.tests.filter(({ credited }) => credited),
      bindings,
    ),
    executionFrom: originsOf(decisiveTests(row), bindings),
    knowledge: hasApprovedAuthority(row) ? knowledge : null,
    next: nextStep(item),
  }
}
