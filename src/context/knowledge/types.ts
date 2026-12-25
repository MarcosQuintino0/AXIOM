/** Read permissions and the requested version are explicit on every operation. */
export interface KnowledgeScope {
  organization: string
  product: string
  version: string
  asOf: string
  sources: string[]
  blind: boolean
}

export const kinds = [
  'document',
  'release',
  'evidence',
  'code',
  'ticket',
  'commit',
  'test',
  'rule',
  'decision',
] as const
export type KnowledgeKind = (typeof kinds)[number]

/** Explicit verdict for an exact product revision and its full citation graph. */
export interface KnowledgeReview {
  organization: string
  product: string
  revision: number
  reviewedOn: string
  author: string
  reviewer: string
  verdict: 'confirmed' | 'refuted'
  reason: string
  references: { id: string; digest: string }[]
  /** Cited direct parent that the verdict judges. Without it, the verdict judges every parent. */
  target?: string
}

/** One cited observation. Derived records depend on item IDs in the same version. */
export interface KnowledgeItem {
  id: string
  source: string
  kind: KnowledgeKind
  origin: string
  line: number
  version: string
  text: string
  validFrom?: string
  validTo?: string
  claim?: { key: string; value: string }
  derivedFrom?: string[]
  review?: KnowledgeReview
}

/** Use this contract when submitting a reviewed statement through the common batch. */
export interface KnowledgeDecision extends KnowledgeItem {
  kind: 'decision'
  review: KnowledgeReview
  derivedFrom: string[]
  validFrom: string
  validTo: string
  claim?: never
}

/** Each supplied source represents its complete contents for this version. */
export interface KnowledgeBatch {
  items: KnowledgeItem[]
  removed?: string[]
  unavailable?: string[]
  revoked?: string[]
}

export interface KnowledgeRecord extends KnowledgeItem {
  stale: boolean
  digest: string
}

export interface KnowledgeConflict {
  key: string
  ids: string[]
}
export interface KnowledgeGap {
  source: string
  reason: 'missing' | 'removed' | 'revoked' | 'unavailable' | 'outside-validity' | 'dependency'
}

export interface KnowledgeView {
  organization: string
  product: string
  version: string
  asOf: string
  revision: number
  items: KnowledgeRecord[]
  conflicts: KnowledgeConflict[]
  gaps: KnowledgeGap[]
}

/** Internal snapshot data never crosses the authorized view boundary. */
export interface Snapshot {
  asOf: string
  revision: number
  version: string
  items: KnowledgeItem[]
  removed: string[]
  unavailable: string[]
}
