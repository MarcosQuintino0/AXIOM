import type { CoverageCounts, CoverageLedger, CoverageRule } from '../../contracts/planning.js'
import { requireThat as check } from '../../core/shared/assertions.js'
import type { RunContext } from '../../core/types.js'
import { runEvidence } from '../coverage-evidence.js'
import { conditionKey, scenarioSignature } from '../scenario.js'

export type EvidenceReader = ReturnType<typeof evidenceReader>
export type CoverageSnapshot = ReturnType<typeof snapshot>
type VerifiedLinks = ReturnType<typeof verifyLinks>['links']
type RuleStage = ReturnType<typeof ruleStage>

/** Reuse a single verified plan/result pair per run during one review. */
export function evidenceReader(ctx: Pick<RunContext, 'state' | 'dir'>) {
  const cache = new Map<string, ReturnType<typeof runEvidence>>()
  return (id: unknown) => {
    const run = ctx.state.runs.find((entry) => entry.id === id)
    check(run?.planHash, 'Experimento ausente do registro: ' + String(id))
    const evidence = cache.get(run.id) ?? runEvidence(ctx, run)
    cache.set(run.id, evidence)
    return evidence
  }
}

function verifyLinks(ledger: CoverageLedger, getEvidence: EvidenceReader) {
  const signatures = new Map<string, string>()
  const links = ledger.links.map((link) => {
    const evidence = getEvidence(link.run)
    const reached = link.assertions.filter((step) => evidence.reached.has(step))
    const checked = link.assertions.flatMap((step) => {
      const outcome = evidence.checked.get(step)
      return outcome ? [{ step, outcome }] : []
    })
    if (checked.length) {
      const lastCheck = Math.max(...checked.map((assertion) => assertion.step))
      signatures.set(link.id, scenarioSignature(evidence.plan.steps, lastCheck))
    }
    return {
      ...link,
      status: evidence.result.status,
      reached,
      checked,
      unchecked: link.assertions.filter((step) => !reached.includes(step)),
    }
  })

  return { links, signatures }
}

function hasContrast(verified: VerifiedLinks, signatures: Map<string, string>) {
  const controls = verified.filter(
    (link) =>
      link.role === 'control' &&
      link.checked.length === link.assertions.length &&
      link.checked.every((assertion) => assertion.outcome === 'passed'),
  )
  return controls.some((control) =>
    verified.some(
      (challenge) =>
        challenge.role === 'challenge' &&
        control.run !== challenge.run &&
        conditionKey(control.condition) !== conditionKey(challenge.condition) &&
        signatures.get(control.id) !== signatures.get(challenge.id),
    ),
  )
}

function contrastedPairs(
  ledger: CoverageLedger,
  links: VerifiedLinks,
  signatures: Map<string, string>,
) {
  const pairs = new Set<string>()
  for (const hypothesis of ledger.hypotheses) {
    for (const rule of hypothesis.rules) {
      const verified = links.filter(
        (link) => link.hypothesis === hypothesis.id && link.rule === rule && link.checked.length,
      )

      if (hasContrast(verified, signatures)) pairs.add(hypothesis.id + '/' + rule)
    }
  }
  return pairs
}

function ruleStage(
  rule: CoverageRule,
  ledger: CoverageLedger,
  links: VerifiedLinks,
  contrast: Set<string>,
) {
  const approved =
    rule.status === 'approved' ||
    ledger.decisions.some(
      (decision) => decision.subject === rule.id && decision.action === 'approve',
    )
  const planned = ledger.hypotheses.some((hypothesis) => hypothesis.rules.includes(rule.id))
  const attempts = links.filter((link) => link.rule === rule.id)
  const checked = approved && attempts.some((link) => link.checked.length)
  return {
    id: rule.id,
    approved,
    planned,
    attempted: attempts.length > 0,
    verified: checked,
    divergent:
      checked &&
      attempts.some((link) => link.checked.some((assertion) => assertion.outcome === 'failed')),
    contrasted:
      approved &&
      ledger.hypotheses.some((hypothesis) => contrast.has(hypothesis.id + '/' + rule.id)),
  }
}

function coverageTotals(ledger: CoverageLedger, rules: RuleStage[]): CoverageCounts {
  const counts: CoverageCounts = {
    cataloged: rules.length,
    hypotheses: ledger.hypotheses.length,
    decisions: ledger.decisions.length,
    links: ledger.links.length,
    reviews: ledger.reviews.length,
    approved: 0,
    planned: 0,
    attempted: 0,
    verified: 0,
    divergent: 0,
    contrasted: 0,
  }
  for (const stage of [
    'approved',
    'planned',
    'attempted',
    'verified',
    'divergent',
    'contrasted',
  ] as const) {
    counts[stage] = rules.filter((rule) => rule[stage]).length
  }

  return counts
}

/** Credit only reached behavioral checks and distinct control/challenge scenarios. */
export function snapshot(ledger: CoverageLedger, getEvidence: EvidenceReader) {
  const { links, signatures } = verifyLinks(ledger, getEvidence)
  const contrast = contrastedPairs(ledger, links, signatures)
  const rules = ledger.rules.map((rule) => ruleStage(rule, ledger, links, contrast))
  return { rules, links, counts: coverageTotals(ledger, rules), contrast }
}
