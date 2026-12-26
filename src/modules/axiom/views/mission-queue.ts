/** Investigações: what waits for the person, what is running and what already ended. */
import {
  blank,
  blockTitle,
  href,
  type LucideName,
  mark,
  sheet,
  sheetEntry,
  v2Link,
} from '../design/components.js'
import { causeLabels } from '../failure-lab/conclude.js'
import type { InvestigationView } from '../failure-lab/model.js'
import type { AttemptSummary } from '../missions/model.js'
import { causeMarks, failureOpen, failureStage, stoppedMarks } from './mission-failure.js'
import { failureWaits, type Need, needs } from './mission-needs.js'
import { effortNames, isActive, isReal, missionHref, type MissionProps } from './mission-shared.js'
import { stageName } from './mission-stages.js'
import { outcomes } from './mission-verdict.js'

type Group = 'waiting' | 'running' | 'done' | 'cancelled'
interface Item {
  group: Group
  /** Orders attempts and failures together, newest first. */
  created: string
  html: string
}

const groups: [Group, LucideName, string][] = [
  ['waiting', 'user-round-check', 'Esperam você'],
  ['running', 'activity', 'Em andamento'],
  ['done', 'check-check', 'Concluídas'],
  ['cancelled', 'circle-stop', 'Canceladas'],
]

function groupOf(attempt: AttemptSummary, need: Need | undefined): Group {
  if (need) return 'waiting'
  if (isActive(attempt)) return 'running'
  return attempt.status === 'cancelled' ? 'cancelled' : 'done'
}

/** The result once it exists, otherwise the need or the current stage. */
function situation(attempt: AttemptSummary, need: Need | undefined) {
  if (attempt.status === 'cancelled') return mark('idle', 'circle-stop', 'Cancelada')
  if (attempt.status === 'error') return mark('fail', 'triangle-alert', 'A execução falhou')
  if (attempt.outcome) {
    const { tone, icon, title } = outcomes[attempt.outcome]
    return mark(tone, icon, title)
  }
  if (need) return mark('warn', attempt.status === 'paused' ? 'pause' : 'circle-help', need.title)
  if (attempt.status === 'queued') return mark('idle', 'clock', 'Na fila')
  return mark('run', 'loader-circle', stageName(attempt))
}

function detail(attempt: AttemptSummary, need: Need | undefined) {
  const { ticketNumber, version, number, kind, team } = attempt
  return [
    `Chamado ${ticketNumber}`,
    `Versão ${version}`,
    isReal(attempt) ? 'Claude' : 'Simulação sem IA',
    effortNames[team.effort],
    ...(kind === 'retest' ? ['Reteste'] : number > 1 ? [`Tentativa ${number}`] : []),
    ...(need && attempt.outcome ? [need.title] : []),
  ].join(' · ')
}

function attemptItem(attempt: AttemptSummary, need: Need | undefined): Item {
  return {
    group: groupOf(attempt, need),
    created: attempt.created,
    html: sheetEntry({
      href: missionHref(attempt.id),
      title: attempt.title,
      detail: detail(attempt, need),
      icon: 'clipboard-list',
      asideHtml: situation(attempt, need),
    }),
  }
}

function failureMark(view: InvestigationView) {
  const { status, conclusion } = view
  if (status === 'queued') return mark('idle', 'clock', 'Na fila')
  if (status === 'running') return mark('run', 'loader-circle', failureStage(view))
  if (status !== 'done') return mark(...stoppedMarks[status])
  const cause = conclusion?.cause ?? 'inconclusive'
  return mark(...causeMarks[cause], causeLabels[cause])
}

function failureGroup(view: InvestigationView): Group {
  if (failureOpen(view)) return 'running'
  if (failureWaits(view)) return 'waiting'
  return view.status === 'cancelled' ? 'cancelled' : 'done'
}

function failureItem(view: InvestigationView): Item {
  const { failure } = view
  return {
    group: failureGroup(view),
    created: view.created,
    html: sheetEntry({
      href: href('failure', { id: view.id }),
      title: failure.spec.title,
      detail: `${failure.project} · Pipeline ${failure.pipeline} · Claude`,
      icon: 'workflow',
      asideHtml: failureMark(view),
    }),
  }
}

function section(items: Item[], [group, icon, title]: (typeof groups)[number]) {
  const own = items.filter((item) => item.group === group)
  if (!own.length) return ''
  const count = `<span class="v2-count">${own.length}</span>`
  return `<section class="v2-group">${blockTitle(icon, title, count)}${sheet(own.map((item) => item.html))}</section>`
}

/** The list of investigations of tickets and of failed automated tests. */
export function missionQueue({ desk, space }: MissionProps) {
  const waiting = new Map(needs(desk).map((need) => [need.attempt.id, need]))
  const items = [
    ...desk.attempts().map((attempt) => attemptItem(attempt, waiting.get(attempt.id))),
    ...(space.options.failures?.investigations() ?? []).map(failureItem),
  ].toSorted((one, other) => other.created.localeCompare(one.created))
  const none = blank({
    icon: 'scan-search',
    title: 'Nenhuma investigação.',
    text: 'Comece por um chamado ou um teste com falha.',
    actionHtml: v2Link({ href: href('home'), label: 'Ir ao painel', kind: 'primary' }),
  })
  const body = groups.map((group) => section(items, group)).join('')
  return `<div class="v2-wide"><h1 class="sr">Investigações</h1><div class="v2-groups">${body || none}</div></div>`
}
