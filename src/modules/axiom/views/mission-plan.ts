/** Test plan and sources of one investigation, and what changed between two plans. */
import {
  backLink,
  crumbLink,
  esc,
  href,
  mark,
  pageTitle,
  trail,
  v2Link,
} from '../design/components.js'
import { block, line } from '../design/v2-detail.js'
import { plural } from '../format.js'
import type { AttemptView, CaseSpec, Plan } from '../missions/model.js'
import { caseList, type CaseListView } from './case-list.js'
import { missionHref, type MissionProps } from './mission-shared.js'

export { caseMark } from './case-shared.js'
export { comparison } from './case-sheet.js'

/** Every scenario with its situation. Empty until the plan is recorded. */
export function planBlock(attempt: AttemptView, view: CaseListView = {}) {
  const compare =
    attempt.plans.length > 1
      ? `<div class="v2-actions">${v2Link({
          href: href('mission', { id: attempt.id, tab: 'plan', compare: 1 }),
          label: 'Comparar com o plano anterior',
          kind: 'link',
        })}</div>`
      : ''
  return caseList(attempt, view, compare)
}

/** The ticket and the rules that give the expected results. */
export function understoodBlock({ desk }: MissionProps, attempt: AttemptView) {
  const spec = desk.ticket(attempt.ticket)?.spec
  if (!spec) return ''
  const rules = desk.catalog.rules(attempt.ticketNumber).map((rule) => {
    const link = v2Link({
      href: href('rule', { id: rule.id, ticket: attempt.ticketNumber }),
      label: `${rule.source} · ${rule.id}`,
      icon: 'book-marked',
      kind: 'link',
    })
    const doubt =
      rule.state === 'divergent' ? mark('warn', 'triangle-alert', 'Fontes divergentes') : ''
    return `<div class="v2-rule"><p>${esc(rule.text)}</p>${link}${doubt}</div>`
  })
  return block(
    { id: 'understood', icon: 'book-open', title: 'Chamado e regras' },
    `<p>${esc(spec.summary)}</p><p class="v2-literal">${esc(spec.description)}</p>`,
    `<h3>Critérios de aceite</h3><ul>${spec.criteria.map((item) => `<li>${esc(item)}</li>`).join('')}</ul>`,
    rules.length ? '<h3>Regras consultadas</h3>' : '',
    ...rules,
  )
}

const names = (cases: CaseSpec[]) =>
  cases.map((item) => `${item.id} ${item.title}`).join('\n') || 'Nenhum'

function changes(first: Plan, last: Plan) {
  const before = new Set(first.cases.map((item) => item.id))
  const after = new Set(last.cases.map((item) => item.id))
  const groups: [string, CaseSpec[]][] = [
    ['Incluídos', last.cases.filter((item) => !before.has(item.id))],
    ['Removidos', first.cases.filter((item) => !after.has(item.id))],
    ['Preservados', first.cases.filter((item) => after.has(item.id))],
  ]
  return groups.map(([title, cases]) =>
    line({
      title,
      lines: [{ text: names(cases) }],
      markHtml: `<small>${plural(cases.length, 'cenário', 'cenários')}</small>`,
    }),
  )
}

/** What changed from the first plan to the current one. */
export function comparePlans(attempt: AttemptView, first: Plan, last: Plan) {
  return `<div class="v2-reader">${trail(
    backLink(missionHref(attempt.id), 'Investigação'),
    crumbLink(href('ticket', { id: attempt.ticket }), `Chamado ${attempt.ticketNumber}`),
  )}${pageTitle({
    title: 'O que mudou no plano',
    subtitle: `Plano ${first.version} e plano ${last.version}`,
  })}${block(
    { id: 'plan', icon: 'git-compare', title: 'Motivo da mudança' },
    `<p class="v2-literal">${esc(last.reason)}</p>`,
    ...changes(first, last),
  )}</div>`
}
