import type { FlowStrategy, FlowSuggestion, Probe, ProbeRole } from '../../contracts/planning.js'
import { requireThat as check } from '../../core/shared/assertions.js'
import { conditionKey as key } from '../scenario.js'

export interface FlowAttempt extends Probe {
  run: string
  runStatus: string
  order: number
}

export type RankedChoice = FlowSuggestion & { rank: number }

interface EffectReview {
  risk: string
  name: string
  effect: number
  rank: number
  attempts: FlowAttempt[]
  choices: RankedChoice[]
}

export const strategyConditions: Record<FlowStrategy, string> = {
  boundary: 'Experimente um valor no limite da regra ou imediatamente além dele.',
  state: 'Exercite a transição a partir de outro estado relevante.',
  reuse:
    'Consuma, libere e volte a usar o recurso pelo fluxo comum. Compare com o estado inicial equivalente e controle o limite excedido.',
  order: 'Altere a ordem, omita uma etapa ou repita o evento quando isso distinguir o efeito.',
  conservation: 'Compare o efeito antes e depois do evento e verifique o que deve ser preservado.',
  representation: 'Varie a representação da mesma entrada ou compare duas formas de ler o efeito.',
  concurrency: 'Sobreponha operações compatíveis e confira o efeito conjunto.',
  integration: 'Verifique o efeito após uma resposta ou condição diferente na integração.',
  visual: 'Varie o espaço disponível ou o conteúdo e confira o efeito na interface.',
}

/** Only product comparisons support flow contrasts or route coverage. */
export const observed = (attempt: Pick<FlowAttempt, 'outcome'>) =>
  attempt.outcome === 'passed' || attempt.outcome === 'failed'
const distinctScenario = (left: FlowAttempt, right: FlowAttempt) =>
  left.run !== right.run &&
  left.signatureVersion === right.signatureVersion &&
  left.signature !== right.signature &&
  key(left.condition) !== key(right.condition)

function suggest(
  review: EffectReview,
  candidate: Omit<FlowSuggestion, 'name' | 'risk' | 'effect'>,
  urgency: number,
) {
  const { attempts, choices, risk, effect, name, rank } = review
  const previous = attempts.filter(
    (attempt) =>
      attempt.role === candidate.role &&
      attempt.strategy === candidate.strategy &&
      key(attempt.condition) === key(candidate.condition),
  ).length
  choices.push({
    risk,
    effect,
    name,
    ...candidate,
    rank: rank + urgency - Math.min(previous * 4, 12),
  })
}

function suggestControl(review: EffectReview, strategy: FlowStrategy | undefined) {
  check(strategy !== undefined, 'Registre estratégias de flow válidas')
  const count = review.attempts.filter((attempt) => attempt.role === 'control').length
  suggest(
    review,
    {
      role: 'control',
      strategy,
      condition: 'Exercite o evento em uma condição de referência válida.',
      reason: 'Obtenha um controle com a asserção do efeito aprovada antes de julgar uma variação.',
    },
    10 - Math.min(count * 3, 9),
  )
}

function suggestChallenge(review: EffectReview, strategy: FlowStrategy, control: FlowAttempt) {
  const prior = review.attempts.filter(
    (attempt) => attempt.role === 'challenge' && attempt.strategy === strategy,
  )
  suggest(
    review,
    {
      role: 'challenge',
      strategy,
      condition: strategyConditions[strategy],
      reason: prior.some(observed)
        ? 'Escolha uma condição e um caminho de execução distintos do controle.'
        : 'Confira o efeito em uma condição ainda sem contraste.',
      ...(control.run ? { run: control.run } : {}),
    },
    9 - Math.min(prior.length * 3, 9),
  )
}

function suggestConfirmation(review: EffectReview, strategy: FlowStrategy, challenge: FlowAttempt) {
  suggest(
    review,
    {
      role: 'confirmation',
      strategy,
      condition: challenge.condition,
      reason: 'Repita a condição da divergência em outra execução e confira o mesmo efeito.',
      ...(challenge.run ? { run: challenge.run } : {}),
    },
    22,
  )
}

function confirms(attempt: FlowAttempt, confirmation: FlowAttempt) {
  return (
    attempt.failure &&
    confirmation.order > attempt.order &&
    confirmation.outcome === 'failed' &&
    confirmation.failure === attempt.failure &&
    confirmation.strategy === attempt.strategy &&
    confirmation.signatureVersion === attempt.signatureVersion &&
    confirmation.signature === attempt.signature &&
    key(confirmation.condition) === key(attempt.condition)
  )
}

function groupAttempts(attempts: FlowAttempt[]) {
  const select = (role: ProbeRole) =>
    attempts.filter((attempt) => attempt.role === role && observed(attempt))
  const controls = select('control').filter((control) => control.outcome === 'passed')
  const challenges = select('challenge')
  const confirmations = select('confirmation')

  return { controls, challenges, confirmations }
}

function compareStrategy(
  review: EffectReview,
  strategy: FlowStrategy,
  grouped: ReturnType<typeof groupAttempts>,
) {
  const { controls, challenges, confirmations } = grouped
  const varied = challenges.filter(
    (challenge) =>
      challenge.strategy === strategy &&
      controls.some((control) => distinctScenario(control, challenge)),
  )
  const divergences = varied.filter((attempt) => attempt.outcome === 'failed')

  const confirmed = divergences.filter((attempt) =>
    confirmations.some((confirmation) => confirms(attempt, confirmation)),
  )
  const pending = divergences.filter((attempt) => !confirmed.includes(attempt))
  for (const challenge of pending) suggestConfirmation(review, strategy, challenge)
  if (controls[0] && !varied.length) suggestChallenge(review, strategy, controls[0])
  return {
    strategy,
    contrasted: Boolean(varied.length),
    divergences: divergences.map((attempt) => attempt.run),
    confirmed: confirmed.map((attempt) => attempt.run),
    pending: pending.map((attempt) => attempt.run),
  }
}

/** Rank alternative observations and remove internal signatures from the public review. */
export function reviewEffect(review: EffectReview, strategiesToTry: FlowStrategy[]) {
  const { name, effect, attempts } = review
  const grouped = groupAttempts(attempts)
  const strategies = strategiesToTry.map((strategy) => compareStrategy(review, strategy, grouped))
  if (!grouped.controls.length) suggestControl(review, strategiesToTry[0])
  return {
    effect,
    name,
    observed: attempts.some(observed),
    unresolved:
      !grouped.controls.length ||
      strategies.some((strategy) => !strategy.contrasted || strategy.pending.length),
    attempts: attempts.map(
      ({
        signature: _signature,
        signatureVersion: _version,
        failure: _failure,
        order: _order,
        ...attempt
      }) => attempt,
    ),
    strategies,
  }
}
