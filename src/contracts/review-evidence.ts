/**
 * A run the host recorded inside a review session. Only identifiers and digests
 * cross this boundary, never observed contents.
 */
export interface AttestedReviewRun {
  id: string
  planHash: string
  resultHash: string
}

/**
 * Facts the host itself recorded about a separate review session: which sealed
 * finding it was opened for, when it was sealed, and the digests of its runs.
 * The host must derive these from its own records, not from reviewer input.
 * They attest session separation only; they say nothing about who reviewed.
 */
export interface ReviewSessionAttestation {
  session: string
  target: { session: string; reportHash: string; finding: string }
  verdict: 'confirmed' | 'refuted' | 'inconclusive'
  sealedAt: string
  /** The host assigns the role of each cited run before the reviewer requests credit. */
  control: string
  source: string
  runs: AttestedReviewRun[]
}

/**
 * Optional host-trusted source of review session facts. Return `undefined` when
 * the session is unknown. Implementations must not resolve caller-supplied paths.
 */
export interface ReviewEvidenceHost {
  reviewSession(session: string): ReviewSessionAttestation | undefined
}
