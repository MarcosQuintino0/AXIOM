import {
  badge,
  empty,
  entry,
  esc,
  history,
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
import { plural, when } from '../format.js'
import { type Automation, automations, bySeverity } from '../health.js'
import type { Workspace } from '../workspace.js'
import type { Props } from './props.js'
import { syncForm } from './shared.js'
import { type Need, needs } from './work-needs.js'
import { queuePanel, sourcesPanel } from './work-side.js'
import { overview } from './work-summary.js'
import { ticketRows } from './work-tickets.js'

function needEntry(need: Need, position: number) {
  return entry({
    title: need.title,
    detail: need.detail,
    leadHtml: `<span class="work-lead">${need.badgeHtml}</span>`,
    asideHtml: linkButton({
      href: need.href,
      label: need.action,
      kind: position ? 'secondary' : 'primary',
    }),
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
      : 'Nenhum chamado reprovado ou inconclusivo e nenhuma automação com falha.',
    icon: limits.length ? 'warn' : 'check',
  })
}

function automationRow({ project, kind, runs, latest, status }: Automation) {
  const link = `<a href="${esc(href('runs', { project }))}">${esc(kind.label)}</a>`
  return [
    `<span class="work-automation">${icon(kind.icon)}${twoLines(link, project)}</span>`,
    badge('pipeline', status),
    history(runs.toReversed().map((run) => run.status)),
    latest ? esc(when(latest.updated)) : 'Nenhuma',
  ]
}

function healthPanel(items: Automation[]) {
  const body = items.length
    ? table({
        label: 'Saúde das automações',
        columns: [
          { label: 'Automação' },
          { label: 'Resultado' },
          { label: 'Últimas 10 execuções' },
          { label: 'Última' },
        ],
        rowsHtml: bySeverity(items).map(automationRow),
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

/** Panorama: what needs a decision, then the health of everything read. */
export function home(props: Props) {
  const { space } = props
  const items = automations(space)
  const rows = ticketRows(space)
  const pending = needs(space, rows, bySeverity(items))
  const list = pending.length
    ? `<div class="work-needs">${pending.map(needEntry).join('')}</div>`
    : calm(space, items)
  return (
    pageHeader({
      title: 'Panorama',
      subtitle: `Automações e chamados de ${space.profile.product}`,
      actionsHtml: syncForm(props),
    }) +
    gapNotice(space) +
    overview(space, rows, items) +
    panel('Precisa de você', list) +
    split(healthPanel(items), queuePanel(rows) + sourcesPanel(space, items))
  )
}
