/** One ticket of Mercado Demo and the choice of the team that investigates it. */
import {
  backLink,
  blockTitle,
  choices,
  crumbLink,
  esc,
  form,
  href,
  mark,
  notice,
  pageTitle,
  selectField,
  sheet,
  sheetEntry,
  trail,
  v2Form,
  v2Link,
} from '../design/components.js'
import { block, disclosure } from '../design/v2-detail.js'
import { plural, when } from '../format.js'
import type {
  AttemptSummary,
  Effort,
  MissionReads,
  RoleKind,
  TicketView,
} from '../missions/model.js'
import { teamOf } from '../missions/team.js'
import { attemptName } from './mission-attempts.js'
import { dollars, modeName } from './mission-mode.js'
import {
  agentDetail,
  baseName,
  effortNames,
  isOpen,
  kindNames,
  missionHref,
  type MissionProps,
  nextNumber,
  situation,
  unavailable,
} from './mission-shared.js'
import { noteLink, sourceLink } from './ticket-source.js'

/** Efforts offered to the person. Older attempts may show another one. */
const offered: readonly Effort[] = ['light', 'moderate', 'high']

const roleWords: [RoleKind, string, string][] = [
  ['coordinator', 'coordenador', 'coordenadores'],
  ['executor', 'executor', 'executores'],
  ['reviewer', 'revisor', 'revisores'],
]
const joined = new Intl.ListFormat('pt-BR')
function teamText(effort: Effort) {
  const { roles, limitMinutes } = teamOf(effort)
  const parts = roleWords.flatMap(([kind, one, many]) => {
    const total = roles.filter((role) => role.kind === kind).length
    return total ? [plural(total, one, many)] : []
  })
  return `${joined.format(parts)} · até ${limitMinutes} min`
}

function effortChoice(selected: Effort, limits?: Readonly<Record<Effort, number>>) {
  return choices({
    name: 'effort',
    legend: 'Esforço',
    selected,
    options: offered.map((effort) => ({
      value: effort,
      title: effortNames[effort],
      text:
        teamText(effort) + (limits ? ` · limite de ${dollars(limits[effort])} com o Claude` : ''),
    })),
  })
}

/** Real agents are a choice of the person, never a silent replacement of the simulation. */
function modeChoice(desk: MissionReads) {
  if (!desk.realAgents)
    return notice(
      'idle',
      'Para investigar com o Claude, abra o painel com AXIOM_AGENTS=1 e AXIOM_REAL_MISSIONS=1.',
      { lead: 'Simulação sem IA.' },
    )
  return choices({
    name: 'mode',
    legend: 'Quem investiga',
    selected: 'agents',
    options: [
      {
        value: 'agents',
        title: 'Claude',
        text: 'Escreve a análise e os cenários. Envia o texto fictício ao provedor e consome cota.',
      },
      { value: '', title: 'Simulação sem IA', text: 'Segue um roteiro pronto, sem custo.' },
    ],
  })
}

function startBlock(props: MissionProps, ticket: TicketView) {
  const { desk, key } = props
  const start = v2Form({
    csrf: key,
    op: 'mission-start',
    id: ticket.id,
    label: 'Investigar',
    icon: 'scan-search',
    kind: 'primary',
    fields: { expected: nextNumber(desk, ticket.id) },
    bodyHtml: modeChoice(desk) + effortChoice('light', desk.realAgents?.limitUsd),
  })
  const custom = v2Link({
    href: href('mission-team', { id: ticket.id }),
    label: 'Personalizar agentes',
    kind: 'link',
  })
  return block(
    { id: 'team', icon: 'users', title: 'Equipe de investigação', asideHtml: custom },
    `<div class="v2-start">${start}</div>`,
    '<p class="v2-quiet">Os testes rodam no laboratório sintético. Enviar ao Zoho simulado exige a sua aprovação.</p>',
  )
}

function requestBlock({ desk }: MissionProps, { spec }: TicketView) {
  const commits = desk.catalog.manifest(spec.version).commits
  const repositories = [...new Set(commits.map((commit) => commit.repository))].join(', ')
  const criteria = spec.criteria.map((item) => `<li>${esc(item)}</li>`).join('')
  return block(
    {
      id: 'request',
      icon: 'clipboard-list',
      title: 'O que foi pedido',
      asideHtml:
        spec.priority === 'high' ? mark('warn', 'chart-no-axes-column', 'Prioridade alta') : '',
    },
    `<p>${esc(spec.summary)}</p><p class="v2-literal">${esc(spec.description)}</p>`,
    `<h3>Critérios de aceite</h3><ul>${criteria}</ul>`,
    `<h3>Versão e ambiente</h3><p class="v2-quiet">${esc(spec.version)} · ${esc(baseName(spec.base))}</p>`,
    repositories ? `<p class="v2-quiet">Repositórios em leitura: ${esc(repositories)}</p>` : '',
  )
}

const attemptEntry = (attempt: AttemptSummary) =>
  sheetEntry({
    title: attemptName(attempt, [attempt]),
    detail: `Versão ${attempt.version} · ${modeName(attempt)} · ${when(attempt.created)}`,
    href: missionHref(attempt.id),
    asideHtml: situation(attempt),
  })

const top = (ticket: TicketView, title: string, subtitle: string, actionsHtml = '') =>
  trail(
    backLink(href('home'), 'Painel'),
    crumbLink(href('activities'), 'Todos os chamados', 'clipboard-list'),
  ) + pageTitle({ title, subtitle: `Chamado ${ticket.spec.number} · ${subtitle}`, actionsHtml })

/** Chamado: what was asked, what will be checked and how much effort to spend. */
export function missionTicket(props: MissionProps) {
  const ticket = props.desk.ticket(props.id)
  if (!ticket) return unavailable('Chamado indisponível')
  const { spec, attempts } = ticket
  const open = attempts.find(isOpen)
  const follow = open
    ? v2Link({
        href: missionHref(open.id),
        label: 'Acompanhar investigação',
        icon: 'activity',
        kind: 'primary',
      })
    : ''
  const earlier = attempts.length
    ? `<section class="v2-group">${blockTitle('history', 'Tentativas e resultados')}${sheet(attempts.map(attemptEntry))}</section>`
    : ''
  const content = [requestBlock(props, ticket), open ? '' : startBlock(props, ticket), earlier]
  const about = `${ticket.source ? 'Zoho' : 'Zoho simulado'} · Versão ${spec.version} · ${spec.area}`
  const actions = `<div class="v2-row">${sourceLink(ticket.source)}${noteLink(ticket.id)}${follow}</div>`
  return `<div class="v2-reader">${top(ticket, spec.title, about, actions)}<div class="v2-stream">${content.join('')}</div></div>`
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
        'O texto fictício do chamado e as orientações vão para o provedor. A chamada pode consumir cota, o custo é desconhecido, não há teto e o agente só sugere.',
        { lead: 'Claude e Codex.' },
      )
    : notice('idle', 'Inicie o painel com AXIOM_AGENTS=1 para usar Claude ou Codex.', {
        lead: 'Só o agente simulado.',
      })

/** Real agents, only when the operator accepted their cost. */
function realTeam({ desk, key }: MissionProps, ticket: TicketView, selected: Effort) {
  const start = v2Form({
    csrf: key,
    op: 'mission-start',
    id: ticket.id,
    label: 'Investigar com o Claude',
    icon: 'scan-search',
    kind: 'primary',
    fields: { expected: nextNumber(desk, ticket.id), mode: 'agents' },
    bodyHtml: effortChoice(selected, desk.realAgents?.limitUsd),
  })
  return block(
    { id: 'real', icon: 'users', title: 'Agentes do Claude' },
    '<p class="v2-quiet">Os agentes escrevem a análise e os cenários. O texto fictício do chamado vai ao provedor e consome cota.</p>',
    `<div class="v2-start">${start}</div>`,
  )
}

/** Personalizar agentes: the effort of the real team and who suggests in the simulation. */
export function missionTeam(props: MissionProps) {
  const { desk } = props
  const ticket = desk.ticket(props.id)
  if (!ticket) return unavailable('Chamado indisponível')
  const selected = offered.find((effort) => effort === props.params.get('effort')) ?? 'light'
  const bodyHtml =
    `<input type="hidden" name="expected" value="${esc(nextNumber(desk, ticket.id))}">` +
    effortChoice(selected) +
    (['executor', 'reviewer', 'coordinator'] as const)
      .map((kind) => clientField(desk, kind))
      .join('')
  const start = form({
    csrf: props.key,
    op: 'mission-start',
    id: ticket.id,
    label: 'Investigar com esta equipe',
    kind: 'primary',
    bodyHtml,
  })
  const team = block(
    { id: 'team', icon: 'users', title: 'Simulação' },
    '<p class="v2-quiet">A simulação executa um roteiro pronto. Os agentes escolhidos aqui só dão sugestões.</p>',
    `<div class="v2-start">${start}</div>`,
    '<p class="v2-quiet">O revisor entra a partir do Moderado. O coordenador, no Pesado.</p>',
  )
  const simulation = clientNotice(desk) + team
  const content = desk.realAgents
    ? realTeam(props, ticket, selected) +
      disclosure(
        { id: 'simulation', label: 'Usar a simulação', kind: 'more' },
        `<div class="v2-stream">${simulation}</div>`,
      )
    : simulation
  return `<div class="v2-reader">${top(ticket, 'Personalizar agentes', 'Vale só para esta investigação')}<div class="v2-stream">${content}</div></div>`
}
