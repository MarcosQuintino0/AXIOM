import type { KnowledgeRecord } from '../../../../context/knowledge/index.js'
import type { Requirement } from '../model.js'
import { compareText } from '../view.js'
import { activeDecisions, grounds } from './grounds.js'
import type {
  CriterionView,
  ExchangeContext,
  PreviousRecord,
  RegressionSuggestion,
} from './model.js'
import { type TaggedRequirement, taggedRequirements } from './outdated.js'

type Action = RegressionSuggestion['action']
type Source = RegressionSuggestion['source']

const NOTHING_CHANGED = ' Nada foi alterado.'
const NEXT_STEPS: Record<Action, string> = {
  'protect-regression': 'Após a revisão, o autor protege a regressão na suíte.',
  'keep-protection': 'Após a revisão, o autor mantém na suíte a proteção que já existe.',
  'review-expectation':
    'Após a revisão, o autor revisa na suíte a expectativa que o parecer refutou.',
  'repeat-review': 'Repita a revisão do parecer antes de o autor editar a suíte.',
  'revise-requirement': 'Após a revisão, o autor atualiza o requisito na suíte pela regra atual.',
  'create-requirement': 'Após a revisão, o autor cria o requisito na suíte a partir da regra.',
}

interface Basis {
  action: Action
  rule: string
  revision: string
  requirement: Requirement | null
  source: Source
}

/** Cases of the rule. With a requirement, only the case that proves it. */
function casesOf({ maintenance }: ExchangeContext, rule: string, only: string | undefined) {
  const cases = maintenance.catalog.rules.find(({ code }) => code === rule)?.cases ?? []
  return cases
    .filter(({ id }) => only === undefined || id === only)
    .map(({ id, spec }) => ({ id, spec }))
}

function effectOf(requirement: Requirement): NonNullable<RegressionSuggestion['effect']> {
  const { operation, condition, step, subject } = requirement
  const { stage, target, field } = subject
  return { operation, condition, step, stage, target, field }
}

function protection({ action, requirement, source }: Basis) {
  if (requirement?.protects !== undefined) return requirement.protects
  if (action !== 'protect-regression') return null
  return ('Divergência confirmada em ' + source.id).slice(0, 120)
}

function suggestion(context: ExchangeContext, basis: Basis): RegressionSuggestion {
  const { action, rule, revision, requirement, source } = basis
  return {
    action,
    rule,
    revision,
    requirement: requirement?.id ?? null,
    cases: casesOf(context, rule, requirement?.case),
    effect: requirement && effectOf(requirement),
    source,
    protects: protection(basis),
    expected: 'author-must-derive-from-rule',
    responsible: context.request.responsible,
    nextStep: NEXT_STEPS[action] + NOTHING_CHANGED,
  }
}

function sourceOf({ id, digest, source, origin, line }: KnowledgeRecord): Source {
  return { id, digest, source, origin, line }
}

/** Action of a decision that grounds the requirement. */
function actionFor(requirement: Requirement, decision: KnowledgeRecord): Action {
  if (decision.review?.verdict === 'refuted') return 'review-expectation'
  return requirement.protects === undefined ? 'protect-regression' : 'keep-protection'
}

function forDecision(
  context: ExchangeContext,
  decision: KnowledgeRecord,
  divergences: PreviousRecord[],
  current: TaggedRequirement[],
) {
  const cited = new Set([
    ...(decision.derivedFrom ?? []),
    ...(decision.review?.references.map(({ id }) => id) ?? []),
  ])
  const examined = divergences.filter(({ record }) => cited.has(record))
  return current.flatMap((match) => {
    const { requirement, tag } = match
    const sameEffect = examined.filter((item) => item.tag.effect === tag.effect)
    if (!sameEffect.length) return []
    const grounded = sameEffect.some((item) => grounds(context, decision, match, item))
    const action = grounded ? actionFor(requirement, decision) : 'repeat-review'
    const { rule, revision } = requirement
    const source = sourceOf(decision)
    return [suggestion(context, { action, rule, revision, requirement, source })]
  })
}

function fromDecisions(context: ExchangeContext, previous: PreviousRecord[]) {
  const current = taggedRequirements(context)
  const divergences = previous.filter(({ tag }) => tag.nature === 'divergence')
  const all = activeDecisions(context).flatMap((decision) =>
    forDecision(context, decision, divergences, current),
  )
  // Once a decision answers the requirement, older reviews no longer ask for repetition.
  const answered = new Set(
    all.filter(({ action }) => action !== 'repeat-review').map(({ requirement }) => requirement),
  )
  return all.filter(
    ({ action, requirement }) => action !== 'repeat-review' || !answered.has(requirement),
  )
}

function forCriterion(context: ExchangeContext, criterion: CriterionView) {
  const { rule, state, record } = criterion
  if (!record) return []
  const requirements = context.maintenance.requirements.requirements.filter(
    (item) => item.rule === rule,
  )
  if (state === 'changed')
    return requirements.map((requirement) =>
      suggestion(context, {
        action: 'revise-requirement',
        rule,
        revision: requirement.revision,
        requirement,
        source: record,
      }),
    )
  if (state !== 'linked' || requirements.length) return []
  const { revision } = criterion
  const basis = { action: 'create-requirement' as const, rule, revision, requirement: null }
  return [suggestion(context, { ...basis, source: record })]
}

function order(left: RegressionSuggestion, right: RegressionSuggestion) {
  return (
    compareText(left.rule, right.rule) ||
    compareText(left.requirement ?? '', right.requirement ?? '') ||
    compareText(left.action, right.action) ||
    compareText(left.source.id, right.source.id)
  )
}

/**
 * Turn reviewed decisions and reviewed criteria into suggestions for the suite author. No value
 * expected, observed or of an entity is ever carried: the author derives it from the rule.
 */
export function suggestRegressions(
  context: ExchangeContext,
  previous: PreviousRecord[],
): RegressionSuggestion[] {
  const all = [
    ...fromDecisions(context, previous),
    ...[...context.criteria.values()].flatMap((criterion) => forCriterion(context, criterion)),
  ]
  return [...new Map(all.map((item) => [JSON.stringify(item), item])).values()].sort(order)
}
