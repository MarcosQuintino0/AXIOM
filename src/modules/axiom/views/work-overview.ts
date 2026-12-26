/** What waits for the person in a product, and what the last reading really covers. */
import { empty, entry, href, icon, panel, split } from '../design/components.js'
import { plural } from '../format.js'
import { type Automation, automations, bySeverity } from '../health.js'
import type { Workspace } from '../workspace.js'
import { type Need, needs } from './work-needs.js'
import { sourcesPanel } from './work-side.js'
import { ticketCounts } from './work-summary.js'
import { ticketRows } from './work-tickets.js'

function needEntry(need: Need) {
  return entry({
    href: need.href,
    title: need.title,
    detail: need.detail,
    className: 'need',
    leadHtml: `<span class="work-lead">${need.badgeHtml}</span>`,
    asideHtml: need.markHtml + icon('arrow'),
  })
}

/** Nothing to decide is only good news for what was actually read. */
function calm(space: Workspace, items: Automation[]) {
  const unread = items.filter((item) => !item.runs.length).length
  const limits = [
    unread > 0 && `${plural(unread, 'automação', 'automações')} sem leitura`,
    space.snapshot.gaps.length > 0 && 'há fontes que não responderam',
  ].filter(Boolean)
  const nothingRead = !space.snapshot.tickets.length && unread === items.length
  if (nothingRead) return empty({ title: 'Ainda não há leitura para avaliar.', icon: 'warn' })
  return empty({
    title: 'Nada precisa da sua decisão agora.',
    text: limits.length
      ? `Isso vale só para o que foi lido: ${limits.join(' e ')}.`
      : 'Nenhum chamado esperando você e nenhuma automação com falha.',
    icon: limits.length ? 'warn' : 'check',
  })
}

/** Rejected tickets, broken automations and plans to approve, with the facts that prove them. */
export function waitingPanel(space: Workspace) {
  const items = automations(space)
  const pending = needs(space, ticketRows(space), bySeverity(items))
  if (!pending.length) return panel('Precisa de você', calm(space, items))
  const count = `<small>${plural(pending.length, 'item', 'itens')}</small>`
  const list = `<div class="work-needs">${pending.map(needEntry).join('')}</div>`
  return panel('Precisa de você', list, count)
}

/** How many tickets are in each situation, and which sources were read. */
export const coverage = (space: Workspace) =>
  split(ticketCounts(space, ticketRows(space)), sourcesPanel(space, automations(space)))

/** Recorded investigations that ask for a decision. New tickets are already on the Painel. */
export function decisions(space: Workspace) {
  const found = needs(space, ticketRows(space), automations(space))
  const prefix = href('flow')
  return found.filter((need) => need.href.startsWith(prefix)).length
}
