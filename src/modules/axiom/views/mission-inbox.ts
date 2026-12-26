/** Rows of the list of investigations: one for each ticket and one for each failed test. */
import { href, type LucideName, mark } from '../design/components.js'
import { causeLabels } from '../failure-lab/conclude.js'
import type { FailureLab } from '../failure-lab/lab.js'
import type { InvestigationView } from '../failure-lab/model.js'
import { plural, when } from '../format.js'
import type { Group } from '../list-place.js'
import type { AttemptSummary, MissionReads } from '../missions/model.js'
import { fold } from './library-items.js'
import { attemptName } from './mission-attempts.js'
import { causeMarks, failureOpen, failureStage, stoppedMarks } from './mission-failure-marks.js'
import { modeName } from './mission-mode.js'
import { failureWaits, type Need, needs } from './mission-needs.js'
import { outcomes } from './mission-outcomes.js'
import { isActive, missionHref } from './mission-shared.js'
import { stageName } from './mission-stages.js'

export interface InboxLink {
  title: string
  detail: string
  href: string
  markHtml: string
}
export interface InboxRow extends InboxLink {
  /** Unique in the page, so an open history stays open while the list refreshes. */
  key: string
  group: Group
  icon: LucideName
  /** What waits for the person outside of the page that the row opens. */
  pending: { text: string; label: string; href: string }[]
  /** Label of the closed part. */
  historyLabel: string
  /** Every attempt, newest first. */
  history: InboxLink[]
}

/** The result once it exists, otherwise the need or the current stage. */
function attemptMark(attempt: AttemptSummary, need: Need | undefined) {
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

function ticketGroup(attempts: AttemptSummary[], asked: Need[]): Group {
  if (asked.length) return 'waiting'
  if (attempts.some(isActive)) return 'running'
  return attempts[0]?.status === 'cancelled' ? 'cancelled' : 'done'
}

/** One row for the ticket. Its other attempts and retests stay inside of it. */
function ticketRow(current: AttemptSummary, attempts: AttemptSummary[], asked: Need[]): InboxRow {
  const links = attempts.map((attempt): InboxLink => ({
    title: attemptName(attempt, attempts),
    detail: `Versão ${attempt.version} · ${modeName(attempt)} · ${when(attempt.created)}`,
    href: missionHref(attempt.id),
    // Each reading of the desk may give new objects, so an attempt is known by its identifier.
    markHtml: attemptMark(
      attempt,
      asked.find((need) => need.attempt.id === attempt.id),
    ),
  }))
  const address = missionHref(current.id)
  const pending = asked
    .filter((need) => need.href !== address)
    .map((need) => ({
      text: `${need.title} · ${attemptName(need.attempt, attempts)} · Versão ${need.attempt.version}`,
      label: need.action,
      href: need.href,
    }))
  return {
    key: 'ticket-' + current.ticketNumber,
    group: ticketGroup(attempts, asked),
    icon: 'clipboard-list',
    title: current.title,
    detail: `Chamado ${current.ticketNumber} · Versão ${current.version} · ${attemptName(current, attempts)} · ${modeName(current)}`,
    href: address,
    markHtml: links[0]?.markHtml ?? '',
    pending,
    historyLabel: `Histórico · ${plural(links.length, 'tentativa', 'tentativas')}`,
    history: links,
  }
}

/** Tickets that were investigated, the one with the newest attempt first. */
export function ticketRows(desk: MissionReads): InboxRow[] {
  const asked = needs(desk)
  const tickets = Map.groupBy(desk.attempts(), (attempt) => attempt.ticketNumber)
  return [...tickets].flatMap(([number, own]) => {
    const [current] = own
    const waiting = asked.filter((need) => need.attempt.ticketNumber === number)
    return current ? [ticketRow(current, own, waiting)] : []
  })
}

function failureMark(view: InvestigationView) {
  const { status, conclusion } = view
  if (status === 'queued') return mark('idle', 'clock', 'Na fila')
  if (status === 'running') return mark('run', 'loader-circle', failureStage(view))
  if (status !== 'done') return mark(...stoppedMarks[status])
  const cause = conclusion?.cause ?? 'inconclusive'
  return mark(...causeMarks[cause], causeLabels[cause])
}

function failureGroup(views: InvestigationView[]): Group {
  if (views.some(failureWaits)) return 'waiting'
  if (views.some(failureOpen)) return 'running'
  return views[0]?.status === 'cancelled' ? 'cancelled' : 'done'
}

const failureHref = ({ id }: InvestigationView) => href('failure', { id })

/** One row for the failure of one pipeline. Investigating it again adds to its history. */
function failureRow(current: InvestigationView, views: InvestigationView[]): InboxRow {
  const { failure } = current
  const pending = views
    .slice(1)
    .filter(failureWaits)
    .map((view) => ({
      text: `Resultado para revisar · Investigação ${view.id}`,
      label: 'Ver resultado',
      href: failureHref(view),
    }))
  return {
    key: 'failure-' + failure.id,
    group: failureGroup(views),
    icon: 'workflow',
    title: failure.spec.title,
    detail: `${failure.project} · Pipeline ${failure.pipeline} · ${when(current.created)}`,
    href: failureHref(current),
    markHtml: failureMark(current),
    pending,
    historyLabel: `Histórico · ${plural(views.length, 'investigação', 'investigações')}`,
    history: views.map((view) => ({
      title: `Investigação ${view.id}`,
      detail: when(view.created),
      href: failureHref(view),
      markHtml: failureMark(view),
    })),
  }
}

/** Failed tests that were investigated, the newest investigation first. */
export function failureRows(failures: Pick<FailureLab, 'investigations'> | undefined): InboxRow[] {
  const views = (failures?.investigations() ?? []).toSorted((one, other) =>
    other.created.localeCompare(one.created),
  )
  const tests = Map.groupBy(views, (view) => view.failure.id)
  return [...tests.values()].flatMap((own) => (own[0] ? [failureRow(own[0], own)] : []))
}

/** Search in what the row and its history show, without accents or capitals. */
export function searchRows(rows: InboxRow[], words: string) {
  const wanted = fold(words).replace(/^#/, '')
  return rows.filter(({ title, detail, pending, history }) => {
    const attempts = history.map((entry) => `${entry.title} ${entry.detail}`)
    const text = [title, detail, ...pending.map((item) => item.text), ...attempts].join('\n')
    return fold(text).includes(wanted)
  })
}
