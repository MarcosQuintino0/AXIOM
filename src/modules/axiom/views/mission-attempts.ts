/** Attempts of one ticket: how each one is called and the way from one to another. */
import { esc, lucide } from '../design/components.js'
import { type Place, withPlace } from '../list-place.js'
import type { AttemptSummary } from '../missions/model.js'
import { missionHref, situation } from './mission-shared.js'

/**
 * Such as `Recebimento 2`, or empty when all the attempts of the ticket share one arrival. The
 * numbers of the attempts start again in each arrival, whose identifier is `4521-2`.
 */
export function arrivalName({ ticket, ticketNumber }: AttemptSummary, all: AttemptSummary[]) {
  const repeated = all.some(
    (other) => other.ticketNumber === ticketNumber && other.ticket !== ticket,
  )
  return repeated ? `Recebimento ${ticket.slice(ticketNumber.length + 1)}` : ''
}

/** Such as `Tentativa 2 · Reteste`, after the arrival when the ticket has more than one. */
export function attemptName(attempt: AttemptSummary, all: AttemptSummary[]) {
  const name = `Tentativa ${attempt.number}${attempt.kind === 'retest' ? ' · Reteste' : ''}`
  return [arrivalName(attempt, all), name].filter(Boolean).join(' · ')
}

/**
 * Every attempt of the ticket, with its version and result. The one on the screen has no result
 * here, because the page already tells it and this list does not refresh.
 */
export function attemptsNav(all: AttemptSummary[], current: AttemptSummary, place: Place) {
  const own = all.filter((attempt) => attempt.ticketNumber === current.ticketNumber)
  if (own.length < 2) return ''
  const items = own.map((attempt) => {
    const here = attempt.id === current.id
    const text = `<span><strong>${esc(attemptName(attempt, own))}</strong><small>Versão ${esc(attempt.version)}</small></span>`
    const state = here ? '<small>Nesta página</small>' : situation(attempt)
    const address = esc(withPlace(missionHref(attempt.id), place))
    return `<li><a href="${address}"${here ? ' aria-current="page"' : ''}>${text}${state}</a></li>`
  })
  return `<nav class="v2-attempts" aria-label="Tentativas deste chamado"><p>${lucide('history', 16)}Tentativas deste chamado</p><ul>${items.join('')}</ul></nav>`
}
