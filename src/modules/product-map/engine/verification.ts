import type {
  Binding,
  Criterion,
  Execution,
  MapRow,
  MapTest,
} from '../../../contracts/product-map.js'
import { attemptsFor, type BindingReview, type EvaluationContext } from './attempts.js'
import { compareText } from './delivery.js'

interface AssessedBinding {
  test: MapTest
  reasons: string[]
}

function hasText(value: string | undefined): boolean {
  return Boolean(value?.trim())
}

/** An authority claim needs a reviewer before its criterion is eligible for either measure. */
export function hasApprovedAuthority(criterion: Criterion): boolean {
  return criterion.authority === 'approved' && hasText(criterion.reviewer)
}

function completeReview(binding: Binding): boolean {
  return binding.status === 'reviewed' && hasText(binding.reviewer) && hasText(binding.assertion)
}

/** Keep conflicting conclusive results unstable, and prefer a checked result to a missing one. */
export function executionOf(states: readonly Execution[]): Execution {
  if (states.includes('unstable')) return 'unstable'
  if (states.includes('failed')) return states.includes('passed') ? 'unstable' : 'failed'
  if (states.includes('passed')) return 'passed'
  if (states.includes('inconclusive')) return 'inconclusive'
  if (states.includes('historical')) return 'historical'
  return 'not-run'
}

function bindingReasons(
  binding: Binding,
  agreement: BindingReview,
  states: readonly Execution[],
): string[] {
  const reasons: string[] = []
  if (!agreement.revisionMatches) reasons.push('Vínculo para outra revisão do critério.')
  if (binding.status === 'rejected') reasons.push('Vínculo rejeitado na revisão.')
  else if (!agreement.reviewed) reasons.push('Vínculo sem revisão completa da comparação.')
  if (states.includes('historical')) reasons.push('Há execuções de outra revisão ou contexto.')
  if (states.includes('inconclusive')) reasons.push('Há execuções sem comprovação conclusiva.')
  return reasons
}

function assessBinding(
  criterion: Criterion,
  binding: Binding,
  context: EvaluationContext,
): AssessedBinding {
  const agreement = {
    revisionMatches: binding.revision === criterion.revision,
    reviewed: completeReview(binding),
    authorized: hasApprovedAuthority(criterion),
  }
  const attempts = attemptsFor(binding, context, agreement)
  const states = attempts.map(({ execution }) => execution)
  return {
    test: {
      id: binding.id,
      test: binding.test,
      ...(binding.assertion === undefined ? {} : { assertion: binding.assertion }),
      credited:
        agreement.authorized &&
        agreement.revisionMatches &&
        agreement.reviewed &&
        criterion.mode === 'automated' &&
        binding.kind === 'automated',
      execution: executionOf(states),
      runs: [...new Set(attempts.map(({ run }) => run))],
      attempts,
    },
    reasons: bindingReasons(binding, agreement, states),
  }
}

function authorityReason(criterion: Criterion): string | undefined {
  switch (criterion.authority) {
    case 'candidate':
      return 'Parecer da expectativa pendente.'
    case 'conflict':
      return 'Fontes da expectativa em conflito.'
    case 'stale':
      return 'Fonte ou parecer perdeu vigência.'
    case 'approved':
      return hasApprovedAuthority(criterion) ? undefined : 'Aprovação sem revisor identificado.'
  }
}

function rowReasons(
  criterion: Criterion,
  assessments: readonly AssessedBinding[],
  coverage: { eligible: boolean; covered: boolean; execution: Execution },
): string[] {
  const reasons = new Set<string>()
  const authority = authorityReason(criterion)
  if (authority) reasons.add(authority)
  if (criterion.mode === 'manual') reasons.add('Verificação manual prevista.')
  if (coverage.eligible && !coverage.covered) {
    reasons.add('Sem verificação automatizada revisada para esta revisão.')
  }
  for (const assessment of assessments) {
    for (const reason of assessment.reasons) reasons.add(reason)
  }
  if (coverage.execution === 'not-run') reasons.add('Sem execução registrada para os vínculos.')
  if (coverage.execution === 'failed') reasons.add('Comparação atual divergiu da expectativa.')
  if (coverage.execution === 'unstable')
    reasons.add('Comparações atuais com resultados divergentes.')
  return [...reasons]
}

/** Project reviewed automation and current execution independently for one criterion. */
export function assessCriterion(
  criterion: Criterion,
  bindings: readonly Binding[],
  context: EvaluationContext,
): MapRow {
  const assessments = bindings
    .toSorted((first, second) => compareText(first.id, second.id))
    .map((binding) => assessBinding(criterion, binding, context))
  const tests = assessments.map(({ test }) => test)
  const coverage = {
    eligible: hasApprovedAuthority(criterion) && criterion.mode === 'automated',
    covered: tests.some(({ credited }) => credited),
    execution: executionOf(tests.map(({ execution }) => execution)),
  }
  return {
    id: criterion.id,
    revision: criterion.revision,
    layer: criterion.layer,
    module: criterion.module,
    area: criterion.area,
    ...(criterion.operation === undefined ? {} : { operation: criterion.operation }),
    expected: criterion.expected,
    source: criterion.source,
    authority: criterion.authority,
    ...(criterion.reviewer === undefined ? {} : { reviewer: criterion.reviewer }),
    mode: criterion.mode,
    risk: criterion.risk,
    ...coverage,
    tests,
    reasons: rowReasons(criterion, assessments, coverage),
  }
}
