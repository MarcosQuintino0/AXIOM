import type { Binding, Delivery, MapAttempt, Observation } from '../../../contracts/product-map.js'
import { compareText, indexDeliveries } from './delivery.js'

export interface EvaluationContext {
  delivery: Delivery
  deliveryKey: string
  identifyDelivery: ReturnType<typeof indexDeliveries>
  observations: ReadonlyMap<string, readonly Observation[]>
}

export interface BindingReview {
  revisionMatches: boolean
  reviewed: boolean
  authorized: boolean
}

interface IndexedAttempt {
  attempt: MapAttempt
  deliveryKey: string
}

function compareAttempts(first: IndexedAttempt, second: IndexedAttempt): number {
  return (
    compareText(first.attempt.run, second.attempt.run) ||
    compareText(first.attempt.testRevision, second.attempt.testRevision) ||
    compareText(first.deliveryKey, second.deliveryKey) ||
    Number(first.attempt.checked) - Number(second.attempt.checked) ||
    compareText(first.attempt.outcome, second.attempt.outcome)
  )
}

function attemptFor(
  observation: Observation,
  binding: Binding,
  context: EvaluationContext,
  review: BindingReview,
): IndexedAttempt {
  const { delivery, key: deliveryKey } = context.identifyDelivery(observation.delivery)
  const { run, testRevision, checked, outcome } = observation
  const current =
    review.revisionMatches &&
    testRevision === binding.testRevision &&
    deliveryKey === context.deliveryKey
  const verified = review.reviewed && review.authorized && checked
  return {
    deliveryKey,
    attempt: {
      run,
      testRevision,
      delivery,
      checked,
      outcome,
      execution: current ? (verified ? outcome : 'inconclusive') : 'historical',
    },
  }
}

/** Keep attempts sharing a provider run ID distinct when the delivery or test revision differs. */
export function attemptsFor(
  binding: Binding,
  context: EvaluationContext,
  review: BindingReview,
): MapAttempt[] {
  const attempts = (context.observations.get(binding.id) ?? [])
    .map((observation) => attemptFor(observation, binding, context, review))
    .sort(compareAttempts)
  return attempts
    .filter((attempt, index) => {
      const previous = attempts[index - 1]
      return !previous || compareAttempts(previous, attempt) !== 0
    })
    .map(({ attempt }) => attempt)
}

/** Exclude observations from other products before deriving execution states or references. */
export function createEvaluationContext(
  delivery: Delivery,
  observations: readonly Observation[],
): EvaluationContext {
  const identifyDelivery = indexDeliveries()
  const current = identifyDelivery(delivery)
  return {
    delivery: current.delivery,
    deliveryKey: current.key,
    identifyDelivery,
    observations: Map.groupBy(
      observations.filter(
        ({ delivery: observed }) =>
          observed.organization === delivery.organization && observed.product === delivery.product,
      ),
      ({ binding }) => binding,
    ),
  }
}
