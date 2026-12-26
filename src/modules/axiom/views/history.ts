/** The runs of one automation in one day, opened from the calendar of the main page. */
import { calendarDays, type Day, dayName, daysOf } from '../calendar.js'
import {
  backLink,
  blank,
  crumbLink,
  esc,
  href,
  pageTitle,
  sheet,
  sheetEntry,
  statusMark,
  statusOf,
  trail,
  v2Link,
} from '../design/components.js'
import { when } from '../format.js'
import {
  type Automation,
  automations,
  type Pipeline,
  recentRuns,
  runDate,
  runNumber,
} from '../health.js'
import type { Workspace } from '../workspace.js'
import type { Props } from './props.js'
import { displayName, duration, runHref, testSummary } from './tests-parts.js'

const toPanel = () => backLink(href('home'), 'Painel')

/** Only the newest runs of the day have their tests read, so the others promise nothing. */
function entry(space: Workspace, run: Pipeline, read: Pipeline[]) {
  const told = read.includes(run) || !!space.details.get(run)
  const facts = [
    when(runDate(run)),
    `branch ${run.ref}`,
    !space.options.failures && `commit ${run.sha.slice(0, 8)}`,
    duration(run) && `durou ${duration(run)}`,
    told && testSummary(space, run),
  ]
  return sheetEntry({
    href: runHref(run),
    title: `Execução ${runNumber(run)}`,
    detail: facts.filter(Boolean).join(' · '),
    asideHtml: statusMark(statusOf('pipeline', run.status)),
  })
}

/** Every day of the calendar. It is a plain GET form, so it also works without the script. */
function picker(project: string, days: Day[], chosen: Day) {
  const at = days.indexOf(chosen)
  const step = (day: Day | undefined, label: string, icon: 'chevron-left' | 'chevron-right') =>
    day
      ? v2Link({ href: href('history', { project, day: day.key }), label, icon, compact: true })
      : ''
  const options = days
    .toReversed()
    .map(
      (day) =>
        `<option value="${day.key}"${day === chosen ? ' selected' : ''}>${esc(dayName(day.date))}</option>`,
    )
    .join('')
  return `<form class="v2-days-picker" method="get" action="./"><input type="hidden" name="view" value="history"><input type="hidden" name="project" value="${esc(project)}">${step(days[at - 1], 'Dia anterior', 'chevron-left')}<select name="day" class="input" aria-label="Dia" data-go>${options}</select>${step(days[at + 1], 'Próximo dia', 'chevron-right')}<noscript><button class="v2-btn v2-outline v2-compact">Abrir</button></noscript></form>`
}

function empty(item: Automation, day: Day) {
  const actionHtml = item.latest
    ? v2Link({ href: runHref(item.latest), label: 'Abrir última execução', icon: 'history' })
    : v2Link({ href: href('connections'), label: 'Ver conexões', icon: 'link' })
  if (day.state === 'unread')
    return blank({
      icon: 'triangle-alert',
      title: 'Este dia não foi lido',
      text: 'Não dá para dizer se houve execução nem se os testes passaram.',
      actionHtml,
    })
  return blank({
    icon: 'calendar-days',
    title: 'Nenhuma execução neste dia',
    text: 'A leitura cobre esse dia e não trouxe execuções.',
    actionHtml,
  })
}

const missing = (title: string, text: string) =>
  trail(toPanel()) +
  pageTitle({ title }) +
  blank({
    icon: 'calendar-days',
    title: text,
    actionHtml: v2Link({ href: href('home'), label: 'Voltar ao Painel' }),
  })

/** Histórico do dia. */
export function history({ space, params }: Props) {
  const all = automations(space)
  const item = all.find((entry) => entry.project === params.get('project'))
  if (!item) return missing('Automação não encontrada', 'Este produto não tem essa automação.')
  const days = daysOf(item)
  const day = days.find((entry) => entry.key === params.get('day'))
  if (!day)
    return missing('Dia indisponível', `O calendário mostra os últimos ${calendarDays} dias.`)
  const name = displayName(item, all)
  const suite = crumbLink(href('suite', { project: item.project }), 'Histórico completo')
  const read = recentRuns(day.runs)
  const list = day.runs.length
    ? sheet(day.runs.map((run) => entry(space, run, read)))
    : empty(item, day)
  return `<div class="v2-wide">${trail(toPanel(), suite)}${pageTitle({
    title: `${name}, ${dayName(day.date)}`,
    subtitle: item.project,
    actionsHtml: picker(item.project, days, day),
  })}${list}</div>`
}
