/** What the ticket asked, how it was understood and which sources gave the expected results. */
import { esc, mark, v2Link } from '../design/components.js'
import { block, disclosure, prose } from '../design/v2-detail.js'
import type { AttemptView } from '../missions/model.js'
import { everyCase } from './case-shared.js'
import { ruleHref } from './case-sheet.js'
import { isReal, type MissionProps } from './mission-shared.js'

/** Situation of one criterion, from the cases that cite it. The simulation does not cite them. */
export function criterionMark(attempt: AttemptView, number: number) {
  if (!isReal(attempt)) return ''
  const cases = everyCase(attempt).filter(({ spec }) => spec.rule === `aceite-${number}`)
  if (!cases.length) return mark('idle', 'minus', 'Sem caso ligado')
  if (cases.some(({ status }) => status === 'failed'))
    return mark('fail', 'circle-x', 'Falha em caso vinculado')
  const isPartial = attempt.limits.some((text) =>
    text.startsWith(`Critério ${number} sem demonstração`),
  )
  return isPartial || cases.some(({ status }) => status !== 'passed')
    ? mark('warn', 'circle-help', 'Sem conclusão')
    : mark('idle', 'check', 'Casos vinculados passaram')
}

const shortText = 420
/** The reading of the first agent. A long one stays closed, and nothing of it is cut. */
function understanding(attempt: AttemptView) {
  const [first] = (attempt.turns ?? []).flatMap(({ answer }) =>
    answer?.task === 'analyze' ? [answer.analysis] : [],
  )
  if (!first) return ''
  const title = 'Como o agente entendeu o chamado'
  return first.length > shortText
    ? disclosure({ id: 'analysis', label: title, kind: 'more' }, prose(first))
    : `<h3>${title}</h3>${prose(first)}`
}

function rules({ desk }: MissionProps, attempt: AttemptView) {
  const used = new Set(everyCase(attempt).map(({ spec }) => spec.rule))
  const items = desk.catalog
    .rules(attempt.ticketNumber)
    .filter(({ id, state }) => used.has(id) || state === 'divergent')
    .map((rule) => {
      const link = v2Link({
        href: ruleHref(rule.id, attempt.ticketNumber),
        label: `Ver regra: ${rule.title}`,
        icon: 'book-marked',
        kind: 'link',
      })
      const doubt =
        rule.state === 'divergent' ? mark('warn', 'triangle-alert', 'Fontes divergentes') : ''
      return `<div class="v2-rule"><p>${esc(rule.text)}</p><div class="v2-row">${link}<small>${esc(rule.source)}</small>${doubt}</div></div>`
    })
  return items.length ? `<h3>Regras consultadas</h3>${items.join('')}` : ''
}

/** The request beside the sources that gave each expected result. */
export function askedBlock(props: MissionProps, attempt: AttemptView) {
  const spec = props.desk.ticket(attempt.ticket)?.spec
  if (!spec) return ''
  const criteria = spec.criteria.map(
    (text, index) => `<li><span>${esc(text)}</span>${criterionMark(attempt, index + 1)}</li>`,
  )
  return block(
    { id: 'understood', icon: 'book-open', title: 'O que foi pedido' },
    `<p>${esc(spec.summary)}</p>`,
    disclosure(
      { id: 'ticket-text', label: 'Ver texto do chamado', kind: 'more' },
      `<p class="v2-literal">${esc(spec.description)}</p>`,
    ),
    criteria.length
      ? `<h3>Critérios de aceite</h3>${isReal(attempt) ? '<p>O agente vinculou cada teste a uma regra. Uma falha pode ter outra causa e afetar mais de uma regra.</p>' : ''}<ul class="v2-criteria">${criteria.join('')}</ul>`
      : '',
    understanding(attempt),
    rules(props, attempt),
  )
}
