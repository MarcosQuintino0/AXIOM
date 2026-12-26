/** Names, addresses and small pieces shared by the screens of Mercado Demo. */
import {
  badge,
  type ButtonProps,
  esc,
  form,
  href,
  pageHeader,
  textLink,
} from '../design/components.js'
import type {
  AgentClient,
  AttemptSummary,
  BaseName,
  Effort,
  MissionReads,
  Phase,
  Role,
  RoleKind,
} from '../missions/model.js'
import type { Props } from './props.js'
import { hidden } from './setup-parts.js'

export interface MissionProps extends Props {
  desk: MissionReads
}
export type MissionView = (props: MissionProps) => string

export const kindNames: Record<RoleKind, string> = {
  coordinator: 'Coordenador',
  executor: 'Executor',
  reviewer: 'Revisor',
}
export const clientNames: Record<AgentClient, string> = {
  simulated: 'Simulado',
  claude: 'Claude',
  codex: 'Codex',
}
export const effortNames: Record<Effort, string> = {
  light: 'Leve',
  moderate: 'Moderado',
  high: 'Alto',
  maximum: 'Máximo',
}
export const phaseNames: Record<Phase, string> = {
  ticket: 'Leitura do chamado',
  sources: 'Git e Knowledge Core',
  impact: 'Análise de impacto',
  plan: 'Plano de testes',
  run: 'Execução dos testes',
  review: 'Revisão',
  verdict: 'Parecer de QA',
}

/** An agent as the person reads it. A simulated one is always named as such. */
export function agentName({ kind, client, number }: Role, numbered = false) {
  const who = client === 'simulated' ? 'simulado' : clientNames[client]
  return `${kindNames[kind]} ${who}${numbered ? ` ${number}` : ''}`
}
/** Display the requested model before the operator chooses a provider. */
export function agentDetail(client: AgentClient, kind: RoleKind = 'executor') {
  if (client === 'simulated') return 'sem IA'
  if (client === 'codex') return 'modelo padrão do cliente'
  return kind === 'coordinator' ? 'Opus 5.6' : 'Sonnet 5.6'
}

/** Fictional laboratory that holds an isolated base. */
export const baseName = (base: BaseName) => `Laboratório ${base}`

const two = (value: number) => String(value).padStart(2, '0')

/** Active time as minutes and seconds. */
export function duration(ms: number) {
  const seconds = Math.floor(ms / 1000)
  return `${two(Math.floor(seconds / 60))} min ${two(seconds % 60)} s`
}
/** Local time of one recorded event. */
export function clock(iso: string) {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return 'Sem horário'
  return [date.getHours(), date.getMinutes(), date.getSeconds()].map(two).join(':')
}

/** Queued, running or recovering: the screen changes without the person. */
export const isActive = ({ status }: AttemptSummary) =>
  status === 'queued' || status === 'running' || status === 'recovering'
/** Still able to produce a result. */
export const isOpen = (attempt: AttemptSummary) => isActive(attempt) || attempt.status === 'paused'

const wasSent = (desk: MissionReads, id: string) =>
  (['report', 'note'] as const).some(
    (kind) => (desk.publication(id, kind)?.state ?? 'draft') !== 'draft',
  )
/** A light attempt accepts a reviewer while open, or after its conclusion if nothing changed. */
export function canRaise(desk: MissionReads, attempt: AttemptSummary) {
  if (attempt.team.effort !== 'light') return false
  if (isOpen(attempt)) return true
  const { version, generation } = desk.installation(attempt.base)
  const same = version === attempt.version && generation === attempt.generation
  return attempt.status === 'ended' && !attempt.reason && same && !wasSent(desk, attempt.id)
}

/** The way back to another screen. */
export const backLink = (view: string, label: string, query: Record<string, string> = {}) =>
  `<div>${textLink({ href: href(view, query), label, icon: 'back' })}</div>`

/** A screen whose item does not exist or does not apply. */
export const unavailable = (title: string, view = 'activities', label = 'Chamados') =>
  pageHeader({ title }) + backLink(view, label)

export type ActProps = ButtonProps & {
  op: string
  id: string
  fields?: Record<string, string>
}

/** A form of one mission operation, with its extra hidden fields. */
export function act(props: MissionProps, { fields = {}, ...action }: ActProps) {
  const bodyHtml = Object.entries(fields)
    .map(([name, value]) => hidden(name, value))
    .join('')
  return form({ ...action, csrf: props.key, bodyHtml })
}

/** The QA result, which only exists when the attempt ends. */
export function resultMark({ outcome }: AttemptSummary) {
  return outcome ? badge('run', outcome) : 'Sem resultado'
}
/** Situation of an attempt: its result when ended, otherwise how the execution is. */
export const situation = (attempt: AttemptSummary) =>
  attempt.outcome ? badge('run', attempt.outcome) : badge('mission', attempt.status)

/** Number a new attempt of this arrival must receive. */
export const nextNumber = (desk: MissionReads, arrival: string) =>
  String((desk.ticket(arrival)?.attempts[0]?.number ?? 0) + 1)

/** Link from an attempt to the ticket it investigates. */
export const ticketLink = ({ ticket, ticketNumber }: AttemptSummary) =>
  `<a href="${esc(href('ticket', { id: ticket }))}">#${esc(ticketNumber)}</a>`
