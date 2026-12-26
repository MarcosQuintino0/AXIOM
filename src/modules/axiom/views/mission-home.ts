/** Panorama and Chamados of Mercado Demo. */
import {
  empty,
  entry,
  esc,
  href,
  linkButton,
  notice,
  pageHeader,
  panel,
  row,
  rowArrow,
  table,
  textLink,
  tile,
} from '../design/components.js'
import type { IconName } from '../design/icons.js'
import type { Tone } from '../design/status.js'
import { plural } from '../format.js'
import type { AttemptSummary, TicketView } from '../missions/model.js'
import { teamOf } from '../missions/team.js'
import { type Need, needs } from './mission-needs.js'
import { act, baseName, isActive, type MissionProps, situation } from './mission-shared.js'

function receive(props: MissionProps, kind: 'primary' | 'secondary' = 'primary') {
  const first = props.desk.catalog.tickets[0]
  if (!first) return ''
  const again = props.desk.tickets().some((item) => item.spec.number === first.number)
  return (
    act(props, {
      op: 'mission-receive',
      id: 'one',
      kind,
      label: again ? 'Receber de novo' : `Receber chamado #${first.number}`,
    }) + act(props, { op: 'mission-receive', id: 'batch', label: 'Receber lote de 10 chamados' })
  )
}

const needEntry = (item: Need) =>
  entry({
    title: `#${item.attempt.ticketNumber} · ${item.title}`,
    detail: item.attempt.title,
    href: item.href,
    leadHtml: tile('warn', 'warn'),
    asideHtml: `<span class="link">${esc(item.action)}</span>`,
  })

const runningEntry = (attempt: AttemptSummary) =>
  entry({
    title: `#${attempt.ticketNumber} · ${attempt.title}`,
    detail: `${attempt.version} · ${baseName(attempt.base)} · Tentativa ${attempt.number}`,
    href: href('mission', { id: attempt.id }),
    asideHtml: situation(attempt),
  })

interface Path {
  symbol: IconName
  tone: Tone
  title: string
  detail: string
  href: string
}

const path = (symbol: IconName, tone: Tone, texts: [string, string], address: string): Path => ({
  symbol,
  tone,
  title: texts[0],
  detail: texts[1],
  href: address,
})

/** Routes that start from the first ticket or from the newest investigation. */
function missionPaths({ desk }: MissionProps) {
  const first = desk.tickets().find((item) => item.spec.number === desk.catalog.tickets[0]?.number)
  const latest = desk.attempts()[0]
  const toTicket = (view: string) => (first ? href(view, { id: first.id }) : href('activities'))
  return [
    path(
      'play',
      'pass',
      [
        'Um clique até o parecer',
        'Comece em Investigar, veja o parecer e confira o relato antes do envio.',
      ],
      toTicket('ticket'),
    ),
    path(
      'term',
      'run',
      ['Escolher Claude ou Codex', 'Compare um executor com uma revisão independente.'],
      toTicket('mission-team'),
    ),
    path(
      'layers',
      'run',
      ['Consultar sem interromper', 'Abra o impacto, o plano e envie uma orientação.'],
      latest ? href('mission', { id: latest.id, tab: 'impact' }) : href('missions'),
    ),
  ]
}

/** Routes that do not depend on what was already received. */
function listPaths() {
  return [
    path(
      'list',
      'pass',
      ['Dez chamados, duas sessões', 'Inicie o lote e acompanhe a fila.'],
      href('activities'),
    ),
    path(
      'doc',
      'pass',
      ['Da correção à Release Note', 'Veja o que foi retestado e o que precisa de aprovação.'],
      href('reports'),
    ),
    path(
      'branch',
      'idle',
      ['Regras e mudanças', 'Veja os commits das versões e as regras consultadas.'],
      href('knowledge'),
    ),
  ]
}

const pathEntry = (item: Path) =>
  entry({
    title: item.title,
    detail: item.detail,
    href: item.href,
    leadHtml: tile(item.symbol, item.tone),
    asideHtml: rowArrow(),
  })

/** Panorama: what needs the person now, what is running and where to go. */
export function missionHome(props: MissionProps) {
  const waiting = needs(props.desk)
  const running = props.desk.attempts().filter(isActive)
  const nothing = empty({ title: 'Nada espera por você agora', icon: 'check' })
  return (
    pageHeader({
      title: 'Panorama do Mercado Demo',
      subtitle: 'Simulação com dados fictícios',
      actionsHtml: receive(props),
    }) +
    notice('idle', 'Nenhuma ação acessa o Zoho, os repositórios ou um produto real.', {
      lead: 'Simulação.',
    }) +
    panel('Precisa de você', waiting.length ? waiting.map(needEntry).join('') : nothing) +
    (running.length ? panel('Em andamento', running.map(runningEntry).join('')) : '') +
    panel('Escolha um percurso', [...missionPaths(props), ...listPaths()].map(pathEntry).join(''))
  )
}

function ticketCells(item: TicketView) {
  const latest = item.attempts[0]
  const link = `<a href="${esc(href('ticket', { id: item.id }))}">#${esc(item.spec.number)} ${esc(item.spec.title)}</a>`
  return [
    link,
    esc(item.spec.version),
    esc(baseName(item.spec.base)),
    latest ? situation(latest) : 'Sem investigação',
    String(item.attempts.length),
    rowArrow(),
  ]
}

function ticketTable(tickets: TicketView[]) {
  const columns = [
    { label: 'Chamado' },
    { label: 'Versão', optional: true },
    { label: 'Ambiente', optional: true },
    { label: 'Situação' },
    { label: 'Tentativas', optional: true },
    { label: 'Abrir', quiet: true },
  ]
  const rowsHtml = tickets.map(ticketCells)
  return `<section class="panel">${table({ label: 'Chamados', columns, rowsHtml })}</section>`
}

function startAll(props: MissionProps, count: number) {
  if (!count) return ''
  return act(props, {
    op: 'mission-start-all',
    id: 'all',
    kind: 'primary',
    label: `Investigar ${count}`,
    fields: { effort: 'light' },
  })
}

/** Chamados: the arrivals of the fictional Zoho, newest first. */
export function missionActivities(props: MissionProps) {
  const tickets = props.desk.tickets().toSorted((a, b) => b.sequence - a.sequence)
  if (!tickets.length)
    return (
      pageHeader({ title: 'Chamados do Zoho', subtitle: 'Zoho simulado' }) +
      empty({
        title: 'Nenhum chamado recebido',
        text: 'Receba um chamado fictício para começar.',
        actionHtml: row(receive(props)),
      })
    )
  const idle = tickets.filter((item) => !item.attempts.length).length
  const minutes = teamOf('light').limitMinutes
  return (
    pageHeader({
      title: 'Chamados do Zoho',
      subtitle: `${plural(idle, 'chamado sem investigação', 'chamados sem investigação')} · Perfil Leve · Até ${minutes} minutos por investigação`,
      actionsHtml: startAll(props, idle),
    }) +
    ticketTable(tickets) +
    row(
      linkButton({ href: href('missions'), label: 'Ver investigações' }),
      textLink({ href: href('home'), label: 'Panorama', icon: 'back' }),
    ) +
    row(receive(props, idle ? 'secondary' : 'primary'))
  )
}
