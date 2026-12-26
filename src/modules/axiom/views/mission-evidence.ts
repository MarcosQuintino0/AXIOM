/** The page of one case, with the same content that the list opens in place. */
import { backLink, blank, crumbLink, esc, href, pageTitle, trail } from '../design/components.js'
import { block, line, part } from '../design/v2-detail.js'
import type { AttemptView, CaseView } from '../missions/model.js'
import { caseMark, everyCase } from './case-shared.js'
import { caseBody } from './case-sheet.js'
import { extrasFor } from './mission-cases.js'
import { isOpen, missionHref, type MissionProps } from './mission-shared.js'
import { vaultOf } from './proof-shared.js'

/** The asked case, otherwise the one that needs attention first. */
function chosen(attempt: AttemptView, asked: string | null) {
  const cases = everyCase(attempt)
  return (
    cases.find((item) => item.spec.id === asked) ??
    cases.find((item) => item.status === 'failed') ??
    cases.find((item) => item.results.length) ??
    cases[0]
  )
}

function others(attempt: AttemptView, current: CaseView, params: URLSearchParams) {
  const rest = everyCase(attempt).filter((item) => item !== current)
  if (!rest.length) return ''
  return block(
    { id: 'others', icon: 'list', title: 'Outros casos' },
    ...rest.map((item) =>
      line({
        title: item.spec.title,
        lines: [],
        markHtml: caseMark(item.status, isOpen(attempt)),
        href: missionHref(attempt.id, item.spec.id, params),
      }),
    ),
  )
}

/** The page of one case, chosen in the address. */
export function scenarioPage(props: MissionProps, attempt: AttemptView) {
  const current = chosen(attempt, props.params.get('case'))
  const links = trail(
    backLink(missionHref(attempt.id, undefined, props.params), 'Investigação'),
    crumbLink(
      href('ticket', { id: attempt.ticket }),
      `Chamado ${attempt.ticketNumber}`,
      'clipboard-list',
    ),
  )
  if (!current)
    return `<div class="v2-result">${links}${pageTitle({ title: 'Casos de teste' })}${blank({ icon: 'clock', title: 'Nenhum caso registrado' })}</div>`
  const { spec, status } = current
  const extras = extrasFor(
    props.desk,
    attempt,
    current,
    vaultOf(props)?.of(attempt.id),
    props.params,
  )
  const isReviewer = (attempt.reviewCases ?? []).includes(current)
  const main = block(
    {
      id: 'evidence',
      icon: 'list-checks',
      title: isReviewer ? 'Caso do revisor' : 'Caso de teste',
      asideHtml: caseMark(status, isOpen(attempt)),
    },
    `<div class="v2-case-body" id="${esc(`caso-${spec.id}`)}">${caseBody(attempt, current, extras, true)}</div>`,
  )
  const body = `<div class="v2-stream">${main}${others(attempt, current, props.params)}</div>`
  const title = pageTitle({ title: spec.title, subtitle: attempt.title })
  return `<div class="v2-result">${links}${title}${isOpen(attempt) ? part('scenario', body) : body}</div>`
}
