import type { CatalogSource } from '../../../../context/knowledge/catalog.js'
import type { KnowledgeView } from '../../../../context/knowledge/index.js'
import type { EvidenceRun, MaintenanceContext } from '../model.js'

/** Reviewed relation between a rule of the suite and one record of the product collection. */
export interface CriterionLink {
  rule: string
  /** Revision of the suite rule when the relation was reviewed. */
  revision: string
  record: string
  /** Digest of the knowledge record when the relation was reviewed. */
  digest: string
}

export interface ExchangeRequest {
  /** Maintenance request, scope and catalog, all relative to the QA root. */
  maintenance: string
  scope: string
  catalog: string
  /** Delivery label of the evidence that corresponds to the version of the scope. */
  delivery: string
  /** Prefix of the sources that this exchange proposes. */
  source: string
  responsible: string
  reviewer: string
  links: CriterionLink[]
}

/**
 * `linked` is the only state in which an approved, unchanged rule supports the criterion.
 * `changed`, `unavailable` and `conflict` withhold every proposal of the rule.
 */
export type CriterionState =
  'linked' | 'unlinked' | 'not-a-rule' | 'changed' | 'unavailable' | 'conflict'

export interface CriterionView {
  rule: string
  revision: string
  state: CriterionState
  /** Current record in the collection. Null when nothing visible corresponds to the link. */
  record: { id: string; digest: string; source: string; origin: string; line: number } | null
}

export interface ExchangeContext {
  request: ExchangeRequest
  maintenance: MaintenanceContext
  /** Evidence under evaluation, always declared current. */
  run: EvidenceRun
  view: KnowledgeView & { excluded: string[] }
  /** Sources of the grant whose access was revoked, even if they left the catalog. */
  revoked: string[]
  /** One entry for each rule of the suite catalog. */
  criteria: ReadonlyMap<string, CriterionView>
}

/** Kinds that the collection treats as observations. A rule can never be proposed. */
export type ProposalKind = 'test' | 'evidence'
export type Nature = 'control' | 'divergence'

export interface Tag {
  /** Product, version, criterion and effect. */
  effect: string
  /** The same effect under one revision of the criterion. */
  revision: string
  kind: ProposalKind
  nature: Nature
}

export interface EvidenceReference {
  evidence: string
  delivery: string
  testRevision: string
  requirement: string
  case: string
  attempts: number
}

export interface Proposal {
  /** Stable for the same product, version, criterion, effect, revision, kind and nature. */
  id: string
  tag: Tag
  /** `known` when the collection already has this proposal. `changed` when only its nature differs. */
  state: 'new' | 'known' | 'changed'
  rule: string
  revision: string
  criterion: CriterionState
  requirements: string[]
  references: EvidenceReference[]
  /** Exact line for the collection, without expected, observed or entity values. */
  text: string
  responsible: string
  nextStep: string
}

/** A requirement that produced no proposal, with a stable reason code. */
export interface Pending {
  requirement: string
  rule: string
  reason: string
  responsible: string
  nextStep: string
}

export interface Material {
  status: 'preview-required' | 'blocked' | 'empty'
  reason: string | null
  files: { path: string; content: string; sha256: string; records: number }[]
  /** Entries to add to the product in the catalog. */
  catalogSources: CatalogSource[]
  /** Proposed sources that the current scope does not grant. */
  missingGrants: string[]
  /** Proposals left for the next exchange because of the input limits. */
  remaining: number
}

/** A record of an earlier exchange found in the collection. */
export interface PreviousRecord {
  tag: Tag
  record: string
  digest: string
  source: string
  stale: boolean
}

export interface OutdatedRecord {
  record: string
  source: string
  reason: 'criterion-revised' | 'result-changed' | 'without-current-proof' | 'source-unavailable'
  responsible: string
  nextStep: string
}

/** Incomplete on purpose: the collection refuses it until an independent reviewer fills it. */
export interface DecisionDraft {
  item: {
    id: string
    source: null
    kind: 'decision'
    origin: null
    line: null
    version: string
    text: string
    validFrom: null
    validTo: null
    derivedFrom: string[]
    review: {
      organization: string
      product: string
      revision: number
      reviewedOn: null
      author: null
      reviewer: null
      verdict: null
      reason: null
      references: { id: string; digest: string }[]
      /** Divergence record under judgment. The rule among the parents only grounds the verdict. */
      target: string
    }
  }
  reviewer: string
  nextStep: string
}

export interface RegressionSuggestion {
  action:
    | 'protect-regression'
    | 'keep-protection'
    | 'review-expectation'
    | 'repeat-review'
    | 'revise-requirement'
    | 'create-requirement'
  rule: string
  revision: string
  requirement: string | null
  cases: { id: string; spec: string }[]
  /** Where the proof is due. Null when no requirement exists yet. */
  effect: {
    operation: string
    condition: string
    step: string
    stage: string
    target: string
    field: string
  } | null
  /** Knowledge record that supports the suggestion. */
  source: { id: string; digest: string; source: string; origin: string; line: number }
  protects: string | null
  /** The author derives the value from the approved rule, never from the observation. */
  expected: 'author-must-derive-from-rule'
  responsible: string
  nextStep: string
}

export interface ExchangeReport {
  schema: 1
  kind: 'automation-exchange'
  status: 'blocked' | 'review' | 'up-to-date'
  acceptance: 'not-granted'
  /** The command only prints. The collection, the suite and the product are never written. */
  applied: false
  identity: {
    organization: string
    product: string
    version: string
    asOf: string
    collectionRevision: number
  }
  evidence: { id: string; delivery: string; testRevision: string }
  responsible: string
  reviewer: string
  criteria: CriterionView[]
  proposals: Proposal[]
  pending: Pending[]
  material: Material
  outdated: OutdatedRecord[]
  decisions: DecisionDraft[]
  regressions: RegressionSuggestion[]
}
