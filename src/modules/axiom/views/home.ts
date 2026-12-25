import {
  badge,
  empty,
  entry,
  esc,
  href,
  icon,
  linkButton,
  notice,
  pageHeader,
  panel,
  split,
  table,
  textLink,
  twoLines,
} from '../design/components.js'
import { plural } from '../format.js'
import { type Automation, automations, bySeverity } from '../health.js'
import type { Workspace } from '../workspace.js'
import type { Props } from './props.js'
import { syncForm } from './shared.js'
import { runBars } from './suites.js'
import { displayName, withKind } from './tests-parts.js'
import { type Need, needs } from './work-needs.js'
import { running } from './work-running.js'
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

function automationRow(item: Automation, all: Automation[]) {
  const address = href('suite', { project: item.project })
  const link = `<a href="${esc(address)}">${esc(displayName(item, all))}</a>`
  return [
    withKind(item, twoLines(link, item.project)),
    badge('pipeline', item.status),
    runBars(item.runs),
  ]
}

function healthPanel(items: Automation[]) {
  const body = items.length
    ? table({
        label: 'Saúde das automações',
        columns: [
          { label: 'Automação' },
          { label: 'Resultado' },
          { label: 'Últimas 10 execuções', optional: true },
        ],
        rowsHtml: bySeverity(items).map((item) => automationRow(item, items)),
      })
    : empty({ title: 'Nenhum registro disponível.' })
  const all = textLink({ href: href('suites'), label: 'Todas', icon: 'arrow' })
  return panel('Saúde das automações', body, all)
}

function gapNotice(space: Workspace) {
  if (!space.snapshot.gaps.length) return ''
  const more = textLink({
    href: href('connections'),
    label: 'Fontes indisponíveis · Ver detalhes',
  })
  return notice('warn', 'Uma ou mais fontes não responderam.', { actionHtml: more })
}

/** A product without repositories has nothing to read yet. */
function firstStep({ product }: Workspace) {
  if (!product || product.repositories.length) return ''
  const open = linkButton({ href: href('repos'), label: 'Ligar repositórios', kind: 'primary' })
  const body = empty({
    title: 'Ligue os repositórios deste produto.',
    text: 'Sem eles não há automações para acompanhar nem testes para rodar.',
    icon: 'branch',
    actionHtml: open,
  })
  return panel('Primeiro passo', body)
}

/** Panorama: what runs now, what waits for the person, then the health of everything read. */
export function home(props: Props) {
  const { space } = props
  const items = automations(space)
  const rows = ticketRows(space)
  const pending = needs(space, rows, bySeverity(items))
  const list = pending.length
    ? `<div class="work-needs">${pending.map(needEntry).join('')}</div>`
    : calm(space, items)
  const count = pending.length
    ? `<small>${plural(pending.length, 'item', 'itens')}</small>`
    : undefined
  return (
    pageHeader({
      title: 'Panorama',
      subtitle: `Automações e chamados de ${space.profile.product}`,
      actionsHtml: syncForm(props),
    }) +
    firstStep(space) +
    gapNotice(space) +
    running(space, items) +
    panel('Precisa de você', list, count) +
    healthPanel(items) +
    split(ticketCounts(space, rows), sourcesPanel(space, items))
  )
}
