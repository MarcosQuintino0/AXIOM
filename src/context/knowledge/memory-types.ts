/** Epistemic class of a remembered fact. Only `rule` can steer a verdict, and only when trusted. */
export const memoryClasses = [
  'observation',
  'hypothesis',
  'proposal',
  'rule',
  'conflict',
  'retired',
] as const
export type MemoryClass = (typeof memoryClasses)[number]

export const sourceKinds = ['ticket', 'code', 'test', 'document', 'execution', 'review'] as const
export type MemorySourceKind = (typeof sourceKinds)[number]

/** Homonymous products stay apart because the key includes organization and scope. */
export interface ProductRef {
  organization: string
  scope: string
  product: string
}

/** A component identity pinned to the version a proof observed. */
export interface ComponentVersion {
  id: string
  version: string
}

/** Where a fact came from, at an exact source revision. */
export interface MemorySource {
  id: string
  kind: MemorySourceKind
  revision: string
}

/** How synthetic test data was produced, never the data itself. */
export interface SyntheticRecipe {
  generator: string
  seed: number
  fields: string[]
  provenance: string
}

/** A claim as a key and its expected value. */
export interface MemoryClaim {
  key: string
  value: string
}

/**
 * What a check actually verified: the full product identity, the delivery, every pinned
 * component version and the exact claim. A check confirms only a fact with the same subject.
 */
export interface CheckSubject {
  product: ProductRef
  delivery: string
  components: ComponentVersion[]
  claim: MemoryClaim
}

/**
 * Current verification from a source independent of the fact's own source. A check without a
 * `subject` (for example, from a ledger written before subjects existed) never confirms a fact.
 */
export interface MemoryCheck {
  source: MemorySource
  checkedOn: string
  evidence: string
  subject?: CheckSubject
}

/** Why a check cannot confirm a fact. An empty list means the check is bound and independent. */
export type BindingGap =
  | 'ticket-source'
  | 'same-source'
  | 'predates-fact'
  | 'unbound'
  | 'product'
  | 'delivery'
  | 'component'
  | 'claim'

/** One revision of a fact. The ledger keeps every revision, never edits in place. */
export interface MemoryFact {
  id: string
  class: MemoryClass
  product: ProductRef
  component: ComponentVersion
  dependsOn?: ComponentVersion[]
  delivery: string
  source: MemorySource
  revision: number
  statement: string
  claim?: MemoryClaim
  recordedOn: string
  validFrom: string
  validTo: string
  evidence: string[]
  recipe?: SyntheticRecipe
  confirmation?: MemoryCheck
}

/** A retirement tombstone. It outlives retention and wins over any restored backup. */
export interface MemoryRetirement {
  id: string
  on: string
  reason: string
  /** The retirement won a tie with a divergent revision of the same number. */
  contested?: true
}

/** A fact restored from a backup, untrusted until reconciled after `takenOn`. */
export interface MemoryQuarantine {
  id: string
  takenOn: string
}

/** Append-only memory of one product. `components` holds the current version of each component. */
export interface MemoryLedger {
  product: ProductRef
  facts: MemoryFact[]
  components: ComponentVersion[]
  aliases: { from: string; to: string }[]
  retired: MemoryRetirement[]
  quarantine: MemoryQuarantine[]
}

export type PendingReason =
  | 'unconfirmed'
  | 'expired'
  | 'component-changed'
  | 'conflicting-revision'
  | 'divergent'
  | 'restored'

/** Latest revision of a fact as seen on one day. */
export interface MemoryEntry {
  fact: MemoryFact
  trusted: boolean
  pending: PendingReason[]
}

export interface MemoryView {
  product: ProductRef
  asOf: string
  entries: MemoryEntry[]
  conflicts: { key: string; ids: string[] }[]
}
