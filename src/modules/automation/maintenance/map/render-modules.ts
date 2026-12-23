import { esc, fold, plural } from './html.js'
import { icon } from './icons.js'
import { label } from './labels.js'
import type { ApiMap, CellStatus } from './model.js'
import { cellTotals, type ModuleGroup, modulesOf } from './modules.js'

const TOP = 6
/** Smallest scale of the chart, so that a small suite does not look like a large one. */
const SCALE = 40
/** Above this total the bar is solid, because single marks would no longer be readable. */
const DENSE = 60

const CHART_ORDER: CellStatus[] = [
  'proven',
  'failed',
  'doubtful',
  'gap',
  'recommended',
  'declared',
  'not-assessed',
  'not-applicable',
]

const CHART_NAMES: Record<CellStatus, [string, string]> = {
  proven: ['comprovado', 'comprovados'],
  failed: ['com falha', 'com falha'],
  doubtful: ['em dúvida', 'em dúvida'],
  gap: ['lacuna', 'lacunas'],
  recommended: ['recomendado', 'recomendados'],
  declared: ['só declarado', 'só declarados'],
  'not-assessed': ['não avaliado', 'não avaliados'],
  'not-applicable': ['não se aplica', 'não se aplicam'],
}

type Totals = ReturnType<typeof cellTotals>

interface Row {
  group: ModuleGroup
  totals: Totals
  size: number
}

const named = ({ status, total }: Totals[number]) => plural(total, ...CHART_NAMES[status])

const inChartOrder = (totals: Totals) =>
  [...totals].sort(
    (left, right) => CHART_ORDER.indexOf(left.status) - CHART_ORDER.indexOf(right.status),
  )

const totalOf = ({ totals }: Row, wanted: CellStatus) =>
  totals.find(({ status }) => status === wanted)?.total ?? 0

/** Failures come first, then doubts, then the number of gaps. The map order breaks ties. */
function byUrgency(left: Row, right: Row) {
  const states: CellStatus[] = ['failed', 'doubtful', 'gap']
  for (const state of states) {
    const difference = totalOf(right, state) - totalOf(left, state)
    if (difference) return difference
  }
  return 0
}

/** Visible words beside the bar: the states that ask for work. */
function openText(row: Row) {
  if (!row.size) return 'sem tipos avaliados'
  const open = row.totals.filter(({ status }) => ['failed', 'doubtful'].includes(status))
  const gap = { status: 'gap' as const, total: totalOf(row, 'gap') }
  return [...open, gap].map((item) => `<span>${named(item)}</span>`).join('')
}

function moduleRow(row: Row) {
  const { group, totals } = row
  const [first] = group.nodes
  const target = group.nodes.length === 1 && first ? first.anchor : group.anchor
  const segments = inChartOrder(totals).map(
    ({ status, total }) => `<span class="seg ${status}" style="--n:${total}"></span>`,
  )
  const words = inChartOrder(totals).map(named).join(', ')
  return (
    `<a class="module" href="#${target}">${icon('cube')}` +
    `<span class="module-name"><strong>${esc(group.name)}</strong> ` +
    `<small>${plural(group.nodes.length, 'operação', 'operações')}</small></span> ` +
    `<span class="bar" aria-hidden="true">${segments.join('')}</span>` +
    `<span class="sr">${words}. </span>` +
    `<span class="module-open">${openText(row)}</span>${icon('chevron')}</a>`
  )
}

function legend(totals: Totals) {
  const items = inChartOrder(totals).map(
    (item) => `<li><span class="key ${item.status}" aria-hidden="true"></span>${named(item)}</li>`,
  )
  return items.length ? `<ul class="legend chart">${items.join('')}</ul>` : ''
}

function chart(rows: Row[]) {
  const longest = Math.max(SCALE, ...rows.map(({ size }) => size))
  const rest = rows.slice(TOP)
  return (
    `<div class="chart-rows${longest > DENSE ? ' dense' : ''}" style="--max:${longest}">` +
    rows.slice(0, TOP).map(moduleRow).join('') +
    (rest.length
      ? fold(`Mais módulos (${rest.length})`, rest.map(moduleRow).join(''), 'more-modules')
      : '') +
    '</div>'
  )
}

/** Matrix states added by module. Every bar uses the same scale and has its totals in words. */
export function renderModules({ operations }: ApiMap) {
  const rows = modulesOf(operations)
    .map((group) => {
      const totals = cellTotals(group.nodes)
      return { group, totals, size: totals.reduce((sum, { total }) => sum + total, 0) }
    })
    .sort(byUrgency)
  const body = rows.length
    ? legend(cellTotals(operations)) + chart(rows)
    : '<p class="empty">Nenhuma operação encontrada nas entradas.</p>'
  return (
    '<article class="panel modules"><div class="panel-head"><h2>Tipos de teste por módulo</h2>' +
    `<span class="muted">${plural(operations.length, 'operação', 'operações')}</span></div>${body}` +
    `<p class="note-line muted">Módulo é o primeiro trecho da rota. “${label('cell', 'gap')}” é um tipo exigido e sem prova.</p></article>`
  )
}
