/** Commits of the versions and the rules used in Mercado Demo. */
import {
  contextHeader,
  entry,
  esc,
  facts,
  href,
  linkButton,
  panel,
  rowArrow,
  statement,
  tabs,
  tile,
} from '../design/components.js'
import type { Commit, MissionReads, Rule, TicketSpec } from '../missions/model.js'
import { backLink, type MissionProps, unavailable } from './mission-shared.js'
import { mark } from './setup-parts.js'

const commitEntry = (commit: Commit) =>
  entry({
    title: `${commit.sha} · ${commit.repository}`,
    detail: `${commit.module}: ${commit.summary}`,
    leadHtml: tile('branch', 'run'),
  })

const ruleEntry = (rule: Rule, ticket: string) =>
  entry({
    title: `${rule.id} · ${rule.title}`,
    detail: rule.text,
    href: href('rule', { id: rule.id, ticket }),
    leadHtml: rule.state === 'approved' ? tile('check', 'pass') : tile('warn', 'warn'),
    asideHtml: rule.state === 'approved' ? rowArrow() : mark('warn', 'warn', 'Divergência'),
  })

const withRules = (desk: MissionReads) =>
  desk.catalog.tickets.filter((ticket) => desk.catalog.rules(ticket.number).length)

function versions(desk: MissionReads, ticket: TicketSpec) {
  const { catalog } = desk
  const fixed = ticket.number === catalog.tickets[0]?.number ? [catalog.fixedVersion] : []
  return [...new Set([ticket.version, ...fixed])]
    .map((version) =>
      panel(
        `Alterações incluídas na versão ${version}`,
        catalog.manifest(version).commits.map(commitEntry).join(''),
        '<small>Manifesto do laboratório</small>',
      ),
    )
    .join('')
}

function impactAction(desk: MissionReads, number: string) {
  const latest = desk.attempts().find((item) => item.ticketNumber === number)
  return latest
    ? linkButton({
        href: href('mission', { id: latest.id, tab: 'impact' }),
        label: 'Ver impacto',
        kind: 'primary',
      })
    : ''
}

/** Knowledge Core of Mercado Demo: sources of one ticket, never of a private product. */
export function missionKnowledge({ desk, params }: MissionProps) {
  const tickets = withRules(desk)
  const asked = params.get('ticket')
  const ticket = asked ? tickets.find((item) => item.number === asked) : tickets[0]
  if (!ticket) return unavailable('Fontes indisponíveis', 'home', 'Panorama')
  const choose = tabs(
    'Chamado',
    tickets.map((item) => ({
      label: `#${item.number}`,
      href: href('knowledge', { ticket: item.number }),
      current: item === ticket,
    })),
  )
  return (
    contextHeader({
      title: 'Git e Knowledge Core',
      partsHtml: ['Mercado Demo', `Versão ${esc(ticket.version)}`, 'Fontes da investigação'],
      actionsHtml: impactAction(desk, ticket.number),
    }) +
    `<div class="tabs-bar">${choose}</div>` +
    versions(desk, ticket) +
    panel(
      'Regras consultadas',
      desk.catalog
        .rules(ticket.number)
        .map((rule) => ruleEntry(rule, ticket.number))
        .join(''),
      '<small>Escopo aprovado do produto</small>',
    )
  )
}

/** One rule and whether it may be used as an expected result. */
export function missionRule({ desk, id, params }: MissionProps) {
  const asked = params.get('ticket')
  const found = withRules(desk)
    .filter((ticket) => !asked || ticket.number === asked)
    .flatMap((ticket) => desk.catalog.rules(ticket.number).map((rule) => ({ rule, ticket })))
    .find((item) => item.rule.id === id)
  if (!found) return unavailable('Regra indisponível', 'knowledge', 'Knowledge Core')
  const { rule, ticket } = found
  const reading =
    rule.state === 'approved'
      ? statement('pass', 'check', 'Aprovada', 'Pode ser usada como resultado esperado.')
      : statement(
          'warn',
          'warn',
          'Divergência',
          'A expectativa continua suspensa. Não vira resultado esperado.',
        )
  return (
    backLink('knowledge', 'Knowledge Core', { ticket: ticket.number }) +
    contextHeader({
      title: rule.title,
      partsHtml: [esc(rule.id), `Chamado #${esc(ticket.number)}`],
    }) +
    reading +
    panel(
      'Regra',
      `<p class="recorded">${esc(rule.text)}</p>` + facts([{ name: 'Fonte', value: rule.source }]),
    )
  )
}
