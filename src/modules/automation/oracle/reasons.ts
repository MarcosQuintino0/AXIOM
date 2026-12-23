export type Disposition = 'accepted' | 'clarify' | 'investigate' | 'characterization' | 'rejected'

type Severity = 'blocker' | 'review'

/** Stable reason codes with their effect. A reason without disposition only informs. */
export const REASONS = {
  'expected-from-observation': [
    'characterization',
    'blocker',
    'Expected value copied from the product',
  ],
  'declared-characterization': ['characterization', undefined, 'Declared as characterization'],
  'inferred-expectation': ['clarify', 'review', 'Expected value was inferred, not approved'],
  'missing-rule': ['clarify', 'review', 'The authority has no such rule'],
  'rule-revision-mismatch': ['clarify', 'review', 'The authority has no such rule revision'],
  'draft-rule': ['clarify', 'review', 'The rule is still a draft'],
  'superseded-rule': ['clarify', 'review', 'The rule was superseded'],
  'source-changed': ['clarify', 'review', 'The rule source is missing or has another hash'],
  'conflicting-rules': ['clarify', 'review', 'Approved rules disagree'],
  'self-approved-rule': ['clarify', 'blocker', 'The suite author approved the rule'],
  'beyond-rule': [
    'clarify',
    'review',
    'The rule does not state this expectation, target or condition',
  ],
  'narrower-than-rule': ['clarify', 'review', 'The comparison is stricter than the rule'],
  'criterion-mismatch': ['rejected', 'blocker', 'The rule does not authorize this criterion'],
  'weaker-than-rule': ['rejected', 'blocker', 'The comparison accepts more than the rule'],
  'different-from-rule': ['rejected', 'blocker', 'The expected value differs from the rule'],
  'product-divergence': ['investigate', 'review', 'The product differs; keep the expected value'],
  'case-not-found': ['clarify', 'blocker', 'The case is not declared in the cited spec'],
  'case-ambiguous': ['clarify', 'blocker', 'The case ID has more than one declaration'],
  'case-excluded': ['clarify', 'blocker', 'The case is skipped or conditionally excluded'],
  'spec-unreadable': ['clarify', 'blocker', 'The cited spec cannot be analyzed'],
  'file-unavailable': ['clarify', 'blocker', 'The spec or a listed file cannot be read'],
  unreviewed: ['clarify', 'blocker', 'No review for this assertion'],
  'self-approval': ['clarify', 'blocker', 'The reviewer is the suite author'],
  'stale-review': ['clarify', 'blocker', 'Content changed after the review'],
  'review-rejected': ['rejected', 'blocker', 'The reviewer rejected the assertion'],
  'unjustified-removal': ['rejected', 'blocker', 'A baseline assertion was removed'],
  'unjustified-change': ['rejected', 'blocker', 'Changed since the baseline without justification'],
  'unjustified-relaxation': [
    'rejected',
    'blocker',
    'Relaxed since the baseline without justification',
  ],
  'expected-changed-without-revision': [
    'rejected',
    'blocker',
    'Expected changed under the same rule',
  ],
  'corrected-to-authority': [undefined, 'review', 'A wrong expected value now follows the rule'],
  'justified-change': [undefined, 'review', 'Change since the baseline was justified'],
  'missing-initial-review': [undefined, 'review', 'No baseline and no independent initial review'],
  'unasserted-expectation': [undefined, 'review', 'An approved expectation has no assertion'],
  'orphan-review': [undefined, 'blocker', 'A reviewed assertion is missing from the manifest'],
  'seal-mismatch': [undefined, 'blocker', 'Authority, reviews or baseline differ from the seal'],
  'missing-execution': [undefined, 'blocker', 'A mandatory run has no reviewed capture'],
  'execution-not-reviewed': [
    undefined,
    'blocker',
    'No accepted assertion is linked to this case, project and test revision',
  ],
  'effect-not-reviewed': [undefined, 'blocker', 'No linked assertion covers the captured effect'],
  'captured-expected-mismatch': [
    undefined,
    'blocker',
    'The executed comparison expects a value that the assertion refuses',
  ],
  'captured-divergence': [undefined, 'blocker', 'The captured value does not meet the assertion'],
  'observed-mismatch': [undefined, 'blocker', 'The declared observation differs from the capture'],
  'not-captured': [undefined, 'blocker', 'The capture has no single value for this subject'],
  'reviewed-file-unavailable': [undefined, 'blocker', 'A pinned file cannot be read'],
  'reviewed-file-changed': [undefined, 'blocker', 'A pinned file changed after the review'],
  'files-missing': [undefined, 'blocker', 'A mandatory run has no list of executed files'],
  'files-duplicated': [undefined, 'blocker', 'A run has more than one list of executed files'],
  'files-incomplete': [undefined, 'blocker', 'The run cannot state every file that it loaded'],
  'unreviewed-file-executed': [undefined, 'blocker', 'The run loaded a file that was not reviewed'],
  'executed-file-differs': [undefined, 'blocker', 'The run loaded other content than reviewed'],
  'reviewed-file-not-executed': [undefined, 'blocker', 'A reviewed file was not executed'],
  'pinned-assertion-unreviewed': [
    undefined,
    'blocker',
    'A pinned comparison names no accepted assertion',
  ],
  'comparison-omitted': [undefined, 'blocker', 'A mandatory comparison was not executed'],
  'comparison-moved': [
    undefined,
    'blocker',
    'A mandatory comparison ran at another step or target',
  ],
  'comparison-weakened': [undefined, 'blocker', 'The executed comparison is weaker than pinned'],
  'comparison-failed': [undefined, 'blocker', 'A mandatory comparison did not match'],
  'comparison-duplicated': [undefined, 'blocker', 'A mandatory comparison has several readings'],
  'capture-missing': [undefined, 'blocker', 'A mandatory run has no captured attempt'],
  'capture-duplicated': [undefined, 'blocker', 'A mandatory run has several captured attempts'],
  'capture-not-passed': [undefined, 'blocker', 'The captured attempt did not pass completely'],
  'capture-pin-mismatch': [undefined, 'blocker', 'Capture reports differ from the pinned ones'],
  'evidence-foreign': [undefined, 'blocker', 'Evidence belongs to no mandatory run'],
  'evidence-not-pinned': [undefined, 'blocker', 'No sealed pin requires this evidence'],
} as const satisfies Record<
  string,
  readonly [Disposition | undefined, Severity | undefined, string]
>

export type Code = keyof typeof REASONS

export interface Finding {
  severity: Severity
  code: Code
  message: string
  assertion?: string
  rule?: string
  expectation?: string
  criterion?: string
  case?: string
  run?: string
  file?: string
  field?: string
}

/** Build a finding with the severity and message of its code. */
export function finding(code: Code, at: Partial<Finding> = {}): Finding {
  const [, severity, message] = REASONS[code]
  return { severity: severity ?? 'review', code, message, ...at }
}

const ORDER: Disposition[] = ['rejected', 'investigate', 'clarify', 'characterization']

/** Pick the most severe disposition; only an assertion without one is accepted. */
export function disposition(codes: Code[]): Disposition {
  const found = new Set<Disposition | undefined>(codes.map((code) => REASONS[code][0]))
  return ORDER.find((item) => found.has(item)) ?? 'accepted'
}
