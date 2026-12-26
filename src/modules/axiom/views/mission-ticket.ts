/** One ticket of Mercado Demo and the choice of the team that investigates it. */
import {
  badge,
  contextHeader,
  effortCards,
  effortNote,
  entry,
  esc,
  figures,
  form,
  href,
  linkButton,
  notice,
  panel,
  selectField,
  stack,
  textLink,
} from '../design/components.js'
import { plural, when } from '../format.js'
import type {
  AttemptSummary,
  Effort,
  MissionReads,
  RoleKind,
  TicketView,
} from '../missions/model.js'
import { efforts, teamOf } from '../missions/team.js'
import {
  agentDetail,
  agentName,
  backLink,
  baseName,
  effortNames,
  isOpen,
  kindNames,
  type MissionProps,
  situation,
  unavailable,
} from './mission-shared.js'

const teamText = (effort: Effort) => {
  const { length } = teamOf(effort).roles
  if (length === 1) return '1 executor'
  return length === 2 ? 'Executor e revisor' : `Equipe de ${length}`
}

const cards = () =>
  efforts.map((effort, position) => ({
    value: effort,
    title: effortNames[effort],
    text: teamText(effort),
    level: position + 1,
  }))

function note(effort: Effort) {
  const team = teamOf(effort)
  const lead = team.roles[0]
  const executors = team.roles.filter((role) => role.kind === 'executor').length
  const reviewed = team.roles.some((role) => role.kind === 'reviewer')
  const text = reviewed
    ? `${plural(executors, 'executor', 'executores')} e 1 revisor`
    : 'Sem revisão independente'
  return effortNote({
    value: effort,
    title: lead ? `${agentName(lead)} · ${agentDetail(lead.client, lead.kind)}` : '',
    text,
    aside: `Até ${team.limitMinutes} min · Custo zero na simulação`,
  })
}

const startFields = (desk: MissionReads, ticket: TicketView) => {
  const expected = String((desk.ticket(ticket.id)?.attempts[0]?.number ?? 0) + 1)
  return `<input type="hidden" name="expected" value="${esc(expected)}">`
}

function effortPanel(props: MissionProps, ticket: TicketView) {
  const clients = ['executor', 'reviewer', 'coordinator']
    .map((kind) => `<input type="hidden" name="${kind}" value="simulated">`)
    .join('')
  const bodyHtml =
    startFields(props.desk, ticket) +
    clients +
    effortCards({ legend: 'Esforço da investigação', cards: cards(), selected: 'light' }) +
    efforts.map(note).join('') +
    '<small>Executa no laboratório. Enviar ao Zoho exige a sua aprovação.</small>'
  const start = form({
    csrf: props.key,
    op: 'mission-start',
    id: ticket.id,
    label: 'Investigar',
    kind: 'primary',
    bodyHtml,
  })
  return panel(
    'Esforço da investigação',
    `<div class="effort-form">${start}</div>`,
    textLink({
      href: href('mission-team', { id: ticket.id }),
      label: 'Personalizar agentes',
      icon: 'arrow',
    }),
  )
}

function requestPanel({ desk }: MissionProps, { spec }: TicketView) {
  const commits = desk.catalog.manifest(spec.version).commits
  const repositories = [...new Set(commits.map((commit) => commit.repository))].join(', ')
  return panel(
    'O que foi pedido',
    stack(
      `<h3>${esc(spec.summary)}</h3><p class="recorded">${esc(spec.description)}</p>`,
      figures([
        { name: 'Versão em teste', value: spec.version },
        { name: 'Ambiente', value: baseName(spec.base) },
        { name: 'Repositórios', value: `${repositories || 'Sem leitura'} · leitura` },
        spec.priority === 'high'
          ? { name: 'Prioridade', value: 'Alta', tone: 'warn' as const }
          : { name: 'Prioridade', value: 'Normal' },
      ]),
    ),
  )
}

const criteria = ({ spec }: TicketView) =>
  panel(
    'Critérios de aceite',
    `<ul>${spec.criteria.map((item) => `<li>${esc(item)}</li>`).join('')}</ul>`,
  )

const attemptEntry = (attempt: AttemptSummary) =>
  entry({
    title: `Tentativa ${attempt.number}${attempt.kind === 'retest' ? ' · Reteste' : ''}`,
    detail: `${attempt.version} · ${when(attempt.created)}`,
    href: href('mission', { id: attempt.id }),
    asideHtml: situation(attempt),
  })

function actions(ticket: TicketView) {
  const open = ticket.attempts.find(isOpen)
  if (open)
    return linkButton({
      href: href('mission', { id: open.id }),
      label: 'Acompanhar investigação',
      kind: 'primary',
    })
  const latest = ticket.attempts[0]
  return latest ? situation(latest) : badge('run', 'pending')
}

/** Chamado: what was asked, what will be checked and how much effort to spend. */
export function missionTicket(props: MissionProps) {
  const ticket = props.desk.ticket(props.id)
  if (!ticket) return unavailable('Chamado indisponível')
  const { spec, attempts } = ticket
  const running = attempts.some(isOpen)
  return (
    backLink('activities', 'Chamados') +
    contextHeader({
      title: spec.title,
      partsHtml: [`#${esc(spec.number)} · Zoho simulado`, esc(spec.area), esc(spec.kind)],
      actionsHtml: actions(ticket),
    }) +
    requestPanel(props, ticket) +
    (running
      ? notice(
          'run',
          'Há uma investigação em andamento. Aguarde o fim ou cancele para começar outra.',
        )
      : effortPanel(props, ticket)) +
    (attempts.length ? panel('Tentativas', attempts.map(attemptEntry).join('')) : '') +
    criteria(ticket)
  )
}

function clientField(desk: MissionReads, kind: RoleKind) {
  const real = (value: 'claude' | 'codex', label: string) => ({
    value,
    label: `${label}, ${agentDetail(value, kind)}`,
    disabled: !desk.allowAssistant,
  })
  return selectField({
    name: kind,
    label: kindNames[kind],
    selected: 'simulated',
    options: [
      { value: 'simulated', label: 'Simulado, sem IA' },
      real('claude', 'Claude'),
      real('codex', 'Codex'),
    ],
  })
}

const clientNotice = (desk: MissionReads) =>
  desk.allowAssistant
    ? notice(
        'warn',
        'O texto fictício do chamado e as orientações vão para o provedor. A chamada pode consumir cota, o custo é desconhecido e o agente só sugere.',
        { lead: 'Claude e Codex.' },
      )
    : notice('idle', 'Inicie o painel com AXIOM_AGENTS=1 para usar Claude ou Codex.', {
        lead: 'Só o agente simulado.',
      })

function teamForm(props: MissionProps, ticket: TicketView, selected: Effort) {
  const bodyHtml =
    startFields(props.desk, ticket) +
    effortCards({ legend: 'Esforço da investigação', cards: cards(), selected }) +
    (['executor', 'reviewer', 'coordinator'] as const)
      .map((kind) => clientField(props.desk, kind))
      .join('') +
    '<small>Revisor entra do perfil Moderado em diante. Coordenador, do Alto em diante. Limites: Leve 20, Moderado 35, Alto 50 e Máximo 80 minutos.</small>'
  const start = form({
    csrf: props.key,
    op: 'mission-start',
    id: ticket.id,
    label: 'Investigar com esta equipe',
    kind: 'primary',
    bodyHtml,
  })
  return `<div class="effort-form">${start}</div>`
}

/** Personalizar agentes: effort and client of each kind, for this investigation only. */
export function missionTeam(props: MissionProps) {
  const ticket = props.desk.ticket(props.id)
  if (!ticket) return unavailable('Chamado indisponível')
  const selected = efforts.find((effort) => effort === props.params.get('effort')) ?? 'light'
  return (
    backLink('ticket', 'Voltar ao chamado', { id: ticket.id }) +
    contextHeader({
      title: 'Personalizar agentes',
      partsHtml: [`Chamado #${esc(ticket.spec.number)}`, 'Vale só para esta investigação'],
    }) +
    clientNotice(props.desk) +
    panel('Equipe', teamForm(props, ticket, selected))
  )
}
