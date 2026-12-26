/** Every case of an investigation, counted by situation, filtered by the address and open in place. */
import { esc, href } from '../design/components.js'
import { block } from '../design/v2-detail.js'
import { plural } from '../format.js'
import { type Place, withPlace } from '../list-place.js'
import type { AttemptView, CaseView } from '../missions/model.js'
import { everyCase } from './case-shared.js'
import { caseEntry, type CaseExtras } from './case-sheet.js'
import { isOpen } from './mission-shared.js'

type Group = 'failed' | 'open' | 'waiting' | 'passed'
/** Order of the list. What differed comes first, because it asks for a decision. */
const groups: { id: Group; label: string; statuses: CaseView['status'][] }[] = [
  { id: 'failed', label: 'Diferentes', statuses: ['failed', 'analysis'] },
  { id: 'open', label: 'Sem conclusão', statuses: ['waiting', 'unknown'] },
  { id: 'waiting', label: 'Não executados', statuses: ['running', 'pending'] },
  { id: 'passed', label: 'Certos', statuses: ['passed'] },
]
const placeOf = ({ status }: CaseView) =>
  groups.findIndex(({ statuses }) => statuses.includes(status))

/** Counted from the cases, so the ones that the reviewer added are never left out. */
function tally(cases: CaseView[]) {
  const count = (status: CaseView['status']) =>
    cases.filter((item) => item.status === status).length
  const [passed, failed, unknown] = [count('passed'), count('failed'), count('unknown')]
  return { passed, failed, unknown, total: cases.length, missing: count('pending') }
}

/** Such as `6 casos: 1 diferente, 4 certos, 1 sem conclusão`. */
export function tallyText(cases: CaseView[]) {
  const { passed, failed, total, missing } = tally(cases)
  const open = total - passed - failed - missing
  const parts = [
    failed && plural(failed, 'diferente', 'diferentes'),
    passed && plural(passed, 'certo', 'certos'),
    open && `${open} sem conclusão`,
    missing && plural(missing, 'não executado', 'não executados'),
  ].filter(Boolean)
  return `${plural(total, 'caso', 'casos')}${parts.length ? `: ${parts.join(', ')}` : ''}`
}

export interface CaseListView {
  /** Value of `cases` in the address. An unknown one shows every case. */
  filter?: string | null
  /** Evidence and rule of each case, when the page has them. */
  extrasOf?: (item: CaseView) => CaseExtras
  /** Actions for all the evidence. Trusted markup. */
  toolsHtml?: string
  /** Filters of the list of investigations, which the links keep. */
  place?: Place
}

function filters(attempt: AttemptView, cases: CaseView[], chosen: string, place: Place) {
  const review = attempt.reviewCases ?? []
  const options = [
    { id: '', label: 'Todos', count: cases.length },
    ...groups.map(({ id, label, statuses }) => ({
      id,
      label: id === 'waiting' && isOpen(attempt) ? 'Em andamento' : label,
      count: cases.filter(({ status }) => statuses.includes(status)).length,
    })),
    { id: 'review', label: 'Do revisor', count: review.length },
  ].filter(({ id, count }) => id === '' || id === chosen || count > 0)
  if (options.length < 3) return ''
  const links = options.map(({ id, label, count }) => {
    const page = href('mission', { id: attempt.id, ...(id && { cases: id }) })
    const address = withPlace(page, place) + '#plan'
    const current = id === chosen ? ' aria-current="true"' : ''
    return `<a href="${esc(address)}"${current}>${label} <span>${count}</span></a>`
  })
  return `<nav class="v2-filters" aria-label="Filtrar casos">${links.join('')}</nav>`
}

function shown(attempt: AttemptView, cases: CaseView[], chosen: string) {
  if (chosen === 'review') return attempt.reviewCases ?? []
  const group = groups.find(({ id }) => id === chosen)
  return group ? cases.filter(({ status }) => group.statuses.includes(status)) : cases
}

/** The list of cases. Empty until the plan is recorded. */
export function caseList(
  attempt: AttemptView,
  { filter, extrasOf, toolsHtml = '', place = { state: '', words: '' } }: CaseListView,
  compareHtml: string,
) {
  const cases = everyCase(attempt).toSorted((one, other) => placeOf(one) - placeOf(other))
  if (!cases.length) return ''
  const chosen = filter === 'review' ? filter : (groups.find(({ id }) => id === filter)?.id ?? '')
  const items = shown(attempt, cases, chosen)
  const last = attempt.plans.at(-1)
  const { passed, failed, unknown, total } = tally(cases)
  const aside = isOpen(attempt)
    ? `${passed + failed + unknown} de ${total} conferidos`
    : tallyText(cases)
  return block(
    {
      id: 'plan',
      icon: 'list-checks',
      title: isOpen(attempt) ? 'Plano de testes' : 'Casos de teste',
      asideHtml: `<small>${aside}</small>`,
    },
    last && attempt.plans.length > 1 ? `<p class="v2-quiet">${esc(last.reason)}</p>` : '',
    toolsHtml,
    filters(attempt, cases, chosen, place),
    `<div class="v2-cases">${items.map((item) => caseEntry(attempt, item, extrasOf?.(item))).join('') || '<p>Nenhum caso nesta situação.</p>'}</div>`,
    compareHtml,
  )
}
