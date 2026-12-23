import { relate } from './constraint.js'
import type { Assertion, Manifest } from './documents.js'
import { type Context, samePerson } from './evaluate.js'
import { type Code, type Finding, finding } from './reasons.js'

type Kind = 'removed' | 'changed' | 'relaxed'

const UNJUSTIFIED = {
  removed: 'unjustified-removal',
  changed: 'unjustified-change',
  relaxed: 'unjustified-relaxation',
} as const

function justification(context: Context, id: string, kind: Kind, revision?: string) {
  const { author } = context.subject.manifest
  return context.reviews.changes.find(
    (item) =>
      item.assertion === id &&
      item.kind === kind &&
      !samePerson(item.reviewer, author) &&
      (revision === undefined || item.ruleRevision === revision),
  )
}

function identity(item: Assertion) {
  return JSON.stringify([
    item.rule,
    item.expectation,
    item.target,
    item.condition ?? null,
    item.criterion,
    item.case,
    item.spec,
    [...item.files].sort(),
  ])
}

function changeKind(before: Assertion, after: Assertion): Kind | undefined {
  const relation = relate(after.constraint, before.constraint)
  const demoted = before.purpose === 'acceptance' && after.purpose === 'characterization'
  if (relation === 'weaker' || demoted) return 'relaxed'
  return relation !== 'same' || identity(before) !== identity(after) ? 'changed' : undefined
}

/** Whether the current rule supports the new value and contradicts the old one. */
function corrected(context: Context, before: Assertion, after: Assertion) {
  const rule = context.subject.rules.find(
    (item) => item.id === after.rule.id && item.revision === after.rule.revision,
  )
  const expectation = rule?.expectations.find((item) => item.id === after.expectation)
  return (
    rule?.status === 'approved' &&
    expectation !== undefined &&
    relate(after.constraint, expectation.constraint) === 'same' &&
    relate(before.constraint, expectation.constraint) !== 'same'
  )
}

function changeCode(context: Context, before: Assertion, after: Assertion): Code | undefined {
  const kind = changeKind(before, after)
  if (!kind) return undefined
  const sameRule = before.rule.id === after.rule.id && before.rule.revision === after.rule.revision
  const newExpected = relate(after.constraint, before.constraint) !== 'same'
  const correction = sameRule && newExpected && corrected(context, before, after)
  if (sameRule && newExpected && !correction) return 'expected-changed-without-revision'
  const revision = before.rule.revision === after.rule.revision ? undefined : after.rule.revision
  if (!justification(context, after.id, kind, revision)) return UNJUSTIFIED[kind]
  return correction ? 'corrected-to-authority' : 'justified-change'
}

function initialFindings({ subject, reviews }: Context): Finding[] {
  const { initial } = reviews
  const independent = initial && !samePerson(initial.reviewer, subject.manifest.author)
  return independent ? [] : [finding('missing-initial-review')]
}

/** Compare the manifest with the preserved one: removals and per-assertion change codes. */
export function compareBaseline(context: Context, baseline: Manifest | undefined) {
  const codes = new Map<string, Code>()
  if (!baseline) return { codes, findings: initialFindings(context) }
  const current = new Map(context.subject.manifest.assertions.map((item) => [item.id, item]))
  const findings: Finding[] = []
  for (const before of baseline.assertions) {
    const after = current.get(before.id)
    if (after) {
      const code = changeCode(context, before, after)
      if (code) codes.set(after.id, code)
    } else {
      const justified = justification(context, before.id, 'removed')
      const code = justified ? 'justified-change' : 'unjustified-removal'
      findings.push(finding(code, { assertion: before.id }))
    }
  }
  return { codes, findings }
}
