/** Automations of the main page: one row for each and one cell for each of the last 30 days. */
import { calendarDays, type Day, dayName, daysOf, type DayState, dayWords } from '../calendar.js'
import {
  blank,
  esc,
  href,
  lucide,
  type LucideName,
  sectionTitle,
  statusMark,
  statusOf,
  symbol,
  v2Link,
} from '../design/components.js'
import { plural, when } from '../format.js'
import { type Automation, automations, bySeverity, runDate } from '../health.js'
import { fullReading } from '../sources.js'
import type { Workspace } from '../workspace.js'
import { mapHref } from './coverage-parts.js'
import type { Props } from './props.js'
import { displayName, runHref } from './tests-parts.js'

const symbols: Partial<Record<string, readonly [LucideName, number]>> = {
  API: ['braces', 0],
  'Front-end': ['monitor', 1],
  Jobs: ['workflow', 2],
  Performance: ['gauge', 3],
  Acessibilidade: ['eye', 1],
  Confiabilidade: ['shield-check', 3],
}

const mapped: Partial<Record<string, readonly [Parameters<typeof mapHref>[0], string]>> = {
  API: ['backend', 'da API'],
  'Front-end': ['frontend', 'do frontend'],
}

/**
 * Way from an automation to its layer of the coverage map, or to the first step without a map.
 * Undefined for the other test types and for a product without registered sources.
 */
export function coverageEntry({ coverage, product }: Workspace, { kind }: Automation) {
  const target = mapped[kind.label]
  if (!target || !coverage || !product?.repositories.length) return
  const [layer, words] = target
  return coverage.map
    ? { href: mapHref(layer), label: `Abrir mapa de cobertura ${words}` }
    : { href: href('coverage-setup'), label: 'Configurar mapa de cobertura' }
}

/** Address of a day: the run itself when there is only one, otherwise the runs of that day. */
const dayHref = (project: string, { key, runs }: Pick<Day, 'key' | 'runs'>) => {
  const [first] = runs
  return first && runs.length === 1 ? runHref(first) : href('history', { project, day: key })
}

const spoken = ({ date, runs, state }: Day) => {
  const count = runs.length > 1 ? `, ${runs.length} execuções` : ''
  return `${dayName(date)}: ${dayWords[state]}${count}`
}

/** The last day is the only Tab stop. The arrow keys reach the others. */
function cells(item: Automation, days: Day[]) {
  return days
    .map((day, position) => {
      const stop = position === days.length - 1 ? '0' : '-1'
      const look = day.state === 'none' ? '' : ' ' + day.state
      return `<a class="v2-day" href="${esc(dayHref(item.project, day))}" tabindex="${stop}" aria-label="${esc(spoken(day))}"><i class="v2-cell${look}"></i></a>`
    })
    .join('')
}

function latest({ latest: run, status }: Automation) {
  const { label, tone } = statusOf('pipeline', status)
  const state = statusMark({ label, tone })
  if (!run) return `<span class="v2-latest">${state}<small>Veja em Conexões</small></span>`
  const failed = tone === 'fail' ? ' failed' : ''
  return `<a class="v2-latest${failed}" href="${esc(runHref(run))}">${state}<small>${esc(when(runDate(run)))}</small></a>`
}

/** The name opens the map when its test type has one. The arrow always opens the runs. */
function entrances(space: Workspace, item: Automation, name: string) {
  const suite = `href="${esc(href('suite', { project: item.project }))}"`
  const map = coverageEntry(space, item)
  if (!map) return { suite, named: suite, arrow: `Abrir ${name}` }
  // The label starts with the visible text, so that voice control finds the link by its name.
  const label = `${name} ${item.project}: ${map.label}`
  return {
    suite,
    named: `href="${esc(map.href)}" title="${esc(map.label)}" aria-label="${esc(label)}"`,
    arrow: `Abrir execuções de ${name}`,
  }
}

function row(space: Workspace, item: Automation, all: Automation[]) {
  const name = displayName(item, all)
  const days = daysOf(item)
  const [icon, look] = symbols[item.kind.label] ?? ['layers', 0]
  const { suite, named, arrow } = entrances(space, item, name)
  const total = days.reduce((sum, day) => sum + day.runs.length, 0)
  const partial = item.runs.length >= fullReading ? 'Só as 100 mais recentes foram lidas' : ''
  const words = `<span> ${total === 1 ? 'execução' : 'execuções'}</span>`
  const count = item.latest ? total + words : 'Sem leitura'
  return `<div class="v2-suite v2-suite-row"><a class="v2-suite-name" ${named}>${symbol(icon, look)}<span><strong>${esc(name)}</strong><small>${esc(item.project)}</small></span></a>${latest(item)}<div class="v2-days" role="group" aria-label="Últimos ${calendarDays} dias de ${esc(name)}">${cells(item, days)}</div><a class="v2-total" ${suite}${partial && ` title="${partial}"`}>${count}</a><a class="v2-link v2-expand" ${suite} aria-label="${esc(arrow)}">${lucide('chevron-right')}</a></div>`
}

/** One mark for each week, over its first day. */
function heading() {
  const day = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short' })
  const now = new Date()
  const ticks = Array.from({ length: calendarDays }, (_, position) => {
    if (position === calendarDays - 1) return '<small>Hoje</small>'
    if (position % 7 || position > calendarDays - 5) return '<small></small>'
    const back = calendarDays - 1 - position
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - back)
    return `<small>${esc(
      day
        .format(date)
        .replace(/ de |\.$/g, ' ')
        .trim(),
    )}</small>`
  })
  return `<div class="v2-suite v2-suite-head" aria-hidden="true"><span>Automação</span><span>Última</span><span class="v2-ticks">${ticks.join('')}</span><span>Execuções</span><span></span></div>`
}

const legendWords: readonly (readonly [DayState, string])[] = [
  ['pass', 'Passou'],
  ['fail', 'Falhou'],
  ['run', 'Em execução'],
  ['other', 'Sem resultado'],
  ['none', 'Nenhuma execução'],
  ['unread', 'Sem leitura'],
]
const legend = () =>
  `<div class="v2-legend">${legendWords
    .map(([state, label]) => `<span><i class="v2-cell ${state}"></i>${label}</span>`)
    .join('')}<small>O dia mostra o resultado da última execução</small></div>`

const isFailing = (item: Automation) => statusOf('pipeline', item.status).tone === 'fail'

function tools({ space, params }: Props, items: Automation[]) {
  const only = params.get('only') === 'fail'
  const failing = items.filter(isFailing).length
  const filter = `<a class="v2-toggle" href="${esc(href('home', only ? {} : { only: 'fail' }))}"${only ? ' aria-current="true"' : ''}>${lucide('list-filter', 16)}Última com falha<span class="v2-count">${failing}</span></a>`
  const link = space.product
    ? v2Link({
        href: href('repo-new'),
        label: 'Vincular repositório',
        icon: 'plus',
        kind: 'link',
      })
    : v2Link({ href: href('repos'), label: 'Ver repositórios', icon: 'git-branch', kind: 'link' })
  return `<div class="v2-history-tools"><div class="v2-row">${lucide('calendar-days', 17)}Últimos ${calendarDays} dias</div><div class="v2-row">${filter}${link}</div></div>`
}

function none({ space }: Props) {
  const { product } = space
  if (space.options.failures)
    return blank({
      icon: 'play',
      title: 'Nenhuma execução ainda',
      text: 'Clique em Rodar testes. Os testes de tela rodam de verdade neste computador.',
    })
  return blank({
    icon: 'git-branch',
    title: product ? 'Nenhum repositório de testes vinculado' : 'Nenhuma automação configurada',
    text: product
      ? 'Vincule um repositório de testes para acompanhar as execuções.'
      : 'Inclua os projetos no perfil local e reinicie a AXIOM.',
    actionHtml: product
      ? v2Link({ href: href('repo-new'), label: 'Vincular repositório', kind: 'primary' })
      : v2Link({ href: href('connections'), label: 'Ver conexões' }),
  })
}

/** Automações: the state of each one now and its last thirty days. */
export function automationsSection(props: Props, asideHtml = '') {
  const items = automations(props.space)
  const only = props.params.get('only') === 'fail'
  const listed = bySeverity(only ? items.filter(isFailing) : items)
  const empty = blank({
    icon: 'circle-check',
    title: 'Nenhuma última execução com falha',
    text: 'Vale só para as automações que foram lidas.',
    actionHtml: v2Link({ href: href('home'), label: 'Ver todas' }),
  })
  const rows = listed.length
    ? heading() + listed.map((item) => row(props.space, item, items)).join('')
    : empty
  const body = items.length ? tools(props, items) + rows + legend() : none(props)
  const count = plural(items.length, 'automação', 'automações')
  return `<section class="v2-section" aria-label="Automações, ${count}">${sectionTitle('Automações', items.length, asideHtml)}<div class="v2-history">${body}</div></section>`
}
