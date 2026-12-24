export interface SupportOmissions {
  budget: number
  limit: number
  /**
   * Terms used by a hit that its source defines in different ways. Terms are counted once per
   * source scope. Present only when positive.
   */
  ambiguous?: number
  /**
   * Terms whose definition was refuted or has unresolved authority, a claim or lineage. Only the count is
   * exposed, never the definition or its ID. Present only when positive.
   */
  withheld?: number
}

export interface Omitted {
  /** Matching glossary entries suppressed because their authority is in doubt. */
  withheldTerms?: number
  inactive: number
  budget: number
  limit: number
  /** Continuations that did not fit. Present only when the option is enabled. */
  continuation?: number
  /**
   * Definitions and reviews that did not fit or could not be offered. Present only when a support
   * option runs in hybrid mode. Records already counted in `budget` or `limit` above are not
   * counted again.
   */
  support?: SupportOmissions
}

/**
 * A delivered item cited by active refutations, even when those reviews were not delivered.
 * A direct refutation disputes the rule. An indirect one only disputes something derived from it.
 */
export interface RefutationAlert {
  kind: 'direct-refutation' | 'indirect-refutation'
  /** ID of the cited record, including a derived reference or a review. */
  rule: string
  count: number
  decisions: string[]
}
