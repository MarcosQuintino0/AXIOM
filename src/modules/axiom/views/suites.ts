import {
  badge,
  esc,
  href,
  notice,
  pageHeader,
  statusOf,
  table,
  timeline,
  twoLines,
} from '../design/components.js'
import { when } from '../format.js'
import {
  type Automation,
  automations,
  bySeverity,
  type Pipeline,
  runDate,
  runNumber,
} from '../health.js'
import type { Props } from './props.js'
import { syncForm } from './shared.js'
import { displayName, fixed, noProjects, runHref, runLink, sheet, withKind } from './tests-parts.js'

const key = (className: string, label: string) =>
  `<li><i class="${className}" aria-hidden="true"></i>${label}</li>`

/** What each bar means. The last key only appears when such a bar is on screen. */
function legend(items: Automation[]) {
  const tones = items.flatMap((item) =>
    item.runs.map((run) => statusOf('pipeline', run.status).tone),
  )
  const other = tones.some((tone) => tone === 'idle' || tone === 'warn')
  return `<ul class="legend" aria-label="Legenda do histórico">${key('tone-pass', 'Passou')}${key('tone-fail full', 'Falhou')}${key('tone-run', 'Em execução')}${other ? key('tone-idle', 'Outra situação') : ''}${key('absent', 'Sem leitura')}<li>Mais antiga à esquerda</li></ul>`
}

const day = (run: Pipeline) => when(runDate(run)).split(', ')[0] ?? ''

/** The last ten runs, oldest first. Each bar opens its run. */
export function runBars(runs: Pipeline[], large = false) {
  const recent = runs.slice(0, 10).toReversed()
  const bars = recent.map((run) => ({
    status: run.status,
    href: runHref(run),
    label: `Execução ${runNumber(run)}, branch ${run.ref}, ${when(runDate(run))}: ${statusOf('pipeline', run.status).label}`,
  }))
  const [first, last] = [recent[0], recent.at(-1)]
  return timeline({
    bars,
    first: first ? (last && day(first) === day(last) ? when(runDate(first)) : day(first)) : '',
    last: last ? when(runDate(last)) : '',
    large,
  })
}

function cells(item: Automation, all: Automation[]) {
  const address = href('suite', { project: item.project })
  const link = `<a href="${esc(address)}">${esc(displayName(item, all))}</a>`
  return [
    withKind(item, twoLines(link, item.project)),
    badge('pipeline', item.status),
    runBars(item.runs),
    item.latest ? runLink(item.latest, when(runDate(item.latest))) : fixed('Nenhuma'),
  ]
}

/** A project without a reading must not be taken for a healthy one. */
function unread(items: Automation[]) {
  const missing = items.filter((item) => !item.latest)
  if (!missing.length) return ''
  const names = missing.map((item) => displayName(item, items))
  const listed = new Intl.ListFormat('pt-BR').format(names)
  const lead = `${listed} ${names.length === 1 ? 'está' : 'estão'} sem leitura.`
  return notice(
    'warn',
    'A última sincronização não trouxe execuções. Isso não quer dizer que os testes passaram. O motivo está em Conexões.',
    { lead },
  )
}

function overview(items: Automation[]) {
  const rowsHtml = bySeverity(items).map((item) => cells(item, items))
  const columns = [
    { label: 'Automação' },
    { label: 'Resultado' },
    { label: 'Últimas 10 execuções', optional: true },
    { label: 'Última', optional: true },
  ]
  return sheet(legend(items) + table({ label: 'Automações', columns, rowsHtml })) + unread(items)
}

/** Automações. */
export function suites(props: Props) {
  const items = automations(props.space)
  return (
    pageHeader({
      title: 'Automações',
      subtitle: 'Uma linha por tipo de teste, cada um no seu repositório',
      actionsHtml: syncForm(props),
    }) + (items.length ? overview(items) : noProjects())
  )
}
