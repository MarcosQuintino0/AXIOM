export interface Omitted {
  inactive: number
  budget: number
  limit: number
  /** Continuations that did not fit. Present only when the option is enabled. */
  continuation?: number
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
