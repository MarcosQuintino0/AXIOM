/** Pieces shared by the screens of the coverage map. */
import type { Coverage } from '../coverage/engine.js'
import type { Area, Case, CoverageMap, Layer } from '../coverage/model.js'
import {
  automated,
  type CaseStatus,
  type Measure,
  percentText,
  selectable,
  statusOf,
} from '../coverage/numbers.js'
import { planStamp } from '../coverage/stamps.js'
import { updateSteps } from '../coverage/update-job.js'
import {
  esc,
  href,
  lucide,
  type LucideName,
  mark,
  type Tone,
  v2Form,
  v2Link,
} from '../design/components.js'
import { plural, when } from '../format.js'
import type { Props } from './props.js'

/** A screen of the map always has the product, its map and the choices of the person. */
export interface CoverageProps extends Props {
  coverage: Coverage
  map: CoverageMap
}

/** Layer asked by the address. The screens are the first one. */
export const layerOf = (params: URLSearchParams): Layer =>
  params.get('layer') === 'api' ? 'backend' : 'frontend'
/** Name of a layer in the address. */
export const layerParam = (layer: Layer) => (layer === 'backend' ? 'api' : 'telas')
/** Icon that stands for a layer. */
export const layerIcon = (layer: Layer): LucideName => (layer === 'backend' ? 'braces' : 'monitor')
/** Address of the map, on one layer and module. */
export const mapHref = (layer: Layer, module?: string) =>
  href('coverage', { layer: layerParam(layer), ...(module && { module }) })
/** Address of one screen or operation. */
export const areaHref = (id: string) => href('coverage-area', { id })
/** Address of a case, with the page that the way back opens. */
export const caseHref = (id: string, from = 'area') => href('coverage-case', { id, from })

/** State of a case in the map on screen. */
export const statusIn = ({ map, coverage }: CoverageProps, item: Case) =>
  statusOf(map, coverage.tests, item)
/** Screen or operation of a case. */
export const areaOf = ({ map }: CoverageProps, item: Case) =>
  map.areas.find((area) => area.id === item.area)
/** Cases of one screen or operation. */
export const casesIn = (map: CoverageMap, area: Area) =>
  map.cases.filter((item) => item.area === area.id)
/** Screens or operations of a module. */
export const moduleAreas = (map: CoverageMap, layer: Layer, module: string) =>
  map.areas.filter((area) => area.layer === layer && area.module === module)
/** Whether the person let the map read the source of this layer. */
export const hasLayer = (map: CoverageMap, layer: Layer) =>
  map.picked.includes(layer === 'backend' ? 'contract' : 'frontend')

const bar = ({ percent }: Measure) =>
  `<span class="v2-cov-bar" aria-hidden="true"><i style="width:${Math.max(0, Math.min(100, percent ?? 0)).toFixed(1)}%"></i></span>`

/** One number of the map with its base. Without a base it says so, instead of zero. */
export function measureBox(label: string, value: Measure) {
  const base = value.eligible
    ? `${value.covered} de ${plural(value.eligible, 'caso', 'casos')} com automação`
    : 'Sem casos com regra definida'
  return `<div class="v2-cov-measure"><div><span>${esc(label)}</span><b>${percentText(value)}</b></div>${bar(value)}<small>${base}</small></div>`
}
/** The same number, small, at the end of a row. */
export function miniMeasure(value: Measure) {
  const base = value.eligible ? `${value.covered} de ${value.eligible}` : 'Sem base'
  const name = value.eligible ? `${base} casos com automação` : 'Sem casos com regra definida'
  return `<span class="v2-cov-mini" role="img" aria-label="${percentText(value)}, ${name}"><b>${percentText(value)}</b>${bar(value)}<span>${base}</span></span>`
}
/** Way to the explanation of the numbers. */
export const mathLink = () =>
  `<a class="v2-link v2-cov-math" href="${esc(href('coverage-math'))}" data-dialog="Como calculamos a cobertura">${lucide('circle-help', 17)}Como calculamos?</a>`

const looks: Record<CaseStatus, readonly [Tone | 'accent', LucideName, string]> = {
  failed: ['fail', 'circle-x', 'Falhou'],
  passed: ['pass', 'circle-check', 'Passou'],
  automated: ['idle', 'circle-dashed', 'Sem execução lida'],
  review: ['warn', 'clock', 'Em revisão'],
  selected: ['accent', 'check', 'Selecionado'],
  later: ['idle', 'clock', 'Para depois'],
  suggestion: ['accent', 'list-checks', 'Sugestão'],
  question: ['warn', 'circle-help', 'Falta regra'],
}
/** A state in icon and words. The accent is a choice, not a result. */
export const tag = (tone: Tone | 'accent', icon: LucideName, label: string) =>
  tone === 'accent'
    ? `<span class="v2-status v2-cov-accent">${lucide(icon, 16)}${esc(label)}</span>`
    : mark(tone, icon, label)

/** State of a case in one icon and one or two words. */
export function caseTag(props: CoverageProps, item: Case) {
  const status = statusIn(props, item)
  if (status === 'question' && props.map.asked.includes(item.id))
    return tag('warn', 'bookmark', 'Dúvida guardada')
  if (status === 'question' && item.observed) return tag('warn', 'triangle-alert', 'Divergência')
  return tag(...looks[status])
}

export interface RowProps {
  href: string
  title: string
  detail: string
  icon?: LucideName
  asideHtml?: string
}
/** A row of a list that opens another page. */
export function covRow({ href: address, title, detail, icon, asideHtml = '' }: RowProps) {
  const symbol = icon ? `<span class="v2-cov-glyph">${lucide(icon, 20)}</span>` : ''
  return `<a class="v2-cov-row" href="${esc(address)}">${symbol}<span class="v2-cov-grow"><strong>${esc(title)}</strong><small>${esc(detail)}</small></span>${asideHtml}${lucide('chevron-right', 18)}</a>`
}
/** Frame around rows. */
export const list = (rowsHtml: string[]) => `<div class="v2-cov-list">${rowsHtml.join('')}</div>`

/** Information that changes how to read the page. The texts are markup made by the caller. */
export function callout(props: {
  icon: LucideName
  html: string
  actionHtml?: string
  warn?: boolean
}) {
  return `<div class="v2-cov-note${props.warn ? ' v2-cov-warn' : ''}">${lucide(props.icon, 21)}<div class="v2-cov-grow">${props.html}</div>${props.actionHtml ?? ''}</div>`
}

/** The single h1 of a page of the map. */
export const heading = (title: string, detail: string, asideHtml = '') =>
  `<header class="v2-cov-head"><div><h1>${esc(title)}</h1>${detail ? `<p>${esc(detail)}</p>` : ''}</div>${asideHtml}</header>`
/** Section with its title and quantity. */
export function group(title: string, html: string, count?: number) {
  const total = count === undefined ? '' : ` <span class="v2-count">${count}</span>`
  return `<section class="v2-cov-group"><h2>${esc(title)}${total}</h2>${html}</section>`
}
/** One subject of a page, with its icon and paragraphs. */
export const factBlock = (icon: LucideName, title: string, html: string, className = '') =>
  `<div class="v2-cov-block${className && ' ' + className}"><h3>${lucide(icon, 18)}${esc(title)}</h3>${html}</div>`
/** One paragraph of plain text. */
export const text = (value: string) => `<p>${esc(value)}</p>`
/** Content that opens on request and keeps its place while the page is refreshed. */
export const more = (id: string, icon: LucideName, label: string, html: string) =>
  `<details class="v2-cov-more" id="${esc(id)}"><summary>${lucide(icon, 18)}<span>${esc(label)}</span>${lucide('chevron-down', 18)}</summary>${html}</details>`

type MapForm = Omit<Parameters<typeof v2Form>[0], 'csrf'>
type Shown = Pick<CoverageProps, 'key' | 'coverage'>
/** Version on screen, sent back by every form. It is empty before the first map. */
const versionShown = ({ coverage }: Shown) => coverage.map?.version ?? ''

/** A form of the map. The server refuses it when another version was opened meanwhile. */
export const mapForm = (props: Shown, form: MapForm) =>
  v2Form({ csrf: props.key, ...form, fields: { ...form.fields, shown: versionShown(props) } })
/** The same, changing the map without losing the place on the page. */
export const softForm = (props: Shown, form: MapForm) =>
  mapForm(props, form).replace('<form ', '<form data-soft ')
/** Attributes of a search that replaces only its results, while they are of the same version. */
export const findIn = (id: string, { map }: CoverageProps) =>
  `data-find="${esc(id)}" data-shown="${esc(map.version)}"`

/** Checkbox of a case. Without scripts, the button beside it sends the choice. */
export function pick(props: CoverageProps, item: Case) {
  const status = statusIn(props, item)
  if (!selectable(status)) return ''
  const on = status === 'selected'
  const hidden = Object.entries({
    ...{ csrf: props.key, op: 'coverage-pick', id: item.id },
    shown: versionShown(props),
  })
    .map(([name, value]) => `<input type="hidden" name="${name}" value="${esc(value)}">`)
    .join('')
  return `<form method="post" action="./" class="v2-cov-pick" data-soft>${hidden}<label><input type="checkbox" name="on" value="1" data-pick="${esc(item.id)}"${on ? ' checked' : ''} aria-label="Selecionar ${esc(item.title)}"></label><noscript><button type="submit" class="v2-link">Salvar</button></noscript></form>`
}

/** Bar with the current selection. */
export function dock(props: CoverageProps) {
  const { length } = props.map.plan
  if (!length) return ''
  const clear = softForm(props, {
    fields: { seen: planStamp(props.map, props.coverage.tests) },
    ...{ op: 'coverage-clear', id: '', label: 'Limpar seleção', kind: 'link' },
  })
  const go = v2Link({
    ...{ href: href('coverage-selection'), label: 'Automatizar', icon: 'play', kind: 'primary' },
  })
  return `<div class="v2-cov-dock"><strong role="status">${plural(length, 'caso selecionado', 'casos selecionados')}</strong>${clear}${go}</div>`
}

/** Cases in a list, each one with its checkbox when it can be selected. */
export function caseList(props: CoverageProps, cases: readonly Case[], from: string) {
  const row = (item: Case) => {
    const detail = item.state === 'question' ? 'Confirme a regra antes de automatizar' : item.why
    const link = covRow({
      ...{ href: caseHref(item.id, from), title: item.title, detail },
      asideHtml: caseTag(props, item),
    })
    return `<div class="v2-cov-choice">${pick(props, item)}${link}</div>`
  }
  return list(cases.map(row))
}

/** The buttons that update the map. Only the person starts an agent. */
function updateActions(props: CoverageProps) {
  const { coverage } = props
  const plain = softForm(props, {
    ...{ op: 'coverage-refresh', id: '', label: 'Atualizar sem IA', icon: 'refresh-cw' },
    kind: coverage.allowed ? 'link' : 'primary',
  }).replace(' data-soft', '')
  if (!coverage.allowed) return plain
  const agent = mapForm(props, {
    ...{ op: 'coverage-update', id: 'claude', icon: 'bot', kind: 'primary' },
    label: 'Atualizar mapa com IA',
  })
  return `<div class="v2-cov-update">${agent}${plain}</div>`
}

const signals = {
  changed: (name: string) => `${name} mudou.`,
  added: (name: string) => `${name} entrou nas fontes.`,
  removed: (name: string) => `${name} saiu das fontes.`,
}
/** The first change in one sentence, and how many others there are. */
function changeTitle({ coverage }: CoverageProps) {
  const { changes } = coverage.check
  const first = coverage.announced[0] ?? changes[0]
  if (!first) return ''
  const others = changes.length - 1
  const rest = others ? ` E mais ${plural(others, 'fonte', 'fontes')}.` : ''
  return signals[first.kind](first.title) + rest
}

function problemBanner({ coverage }: CoverageProps) {
  const retry = v2Link({ href: href('coverage-changes'), label: 'Tentar novamente' })
  return callout({
    ...{ icon: 'triangle-alert', warn: true, actionHtml: retry },
    html: `<b>Falha ao conferir as fontes.</b><p>${esc(coverage.problem)} A última leitura foi preservada.</p>`,
  })
}
function runningBanner({ map }: CoverageProps) {
  const step = updateSteps[map.update?.step ?? 0] ?? ''
  return callout({
    icon: 'refresh-cw',
    html: `<b role="status">Atualizando mapa…</b><p>${esc(step)}</p>`,
    actionHtml: v2Link({
      ...{ href: href('coverage-changes'), label: 'Acompanhar', icon: 'activity', kind: 'link' },
    }),
  })
}
function decisionBanner({ coverage }: CoverageProps) {
  const { pending } = coverage
  const [first] = pending
  const subject = first ? `Regra confirmada: ${first.current}` : ''
  return callout({
    ...{ icon: 'circle-help', warn: true },
    html: `<b>${plural(pending.length, 'regra espera', 'regras esperam')} a sua decisão.</b><p>${esc(subject)}</p>`,
    actionHtml: v2Link({
      href: href('coverage-changes'),
      ...{ label: 'Revisar regra', icon: 'book-open', kind: 'primary' },
    }),
  })
}
function changeBanner(props: CoverageProps) {
  const see = v2Link({
    ...{ href: href('coverage-changes'), label: 'Ver o que mudou', icon: 'file-search' },
    kind: 'link',
  })
  return `<section class="v2-cov-change" aria-label="Mudança nas fontes"><div>${lucide('git-compare', 22)}<div><h2>${esc(changeTitle(props))}</h2><p>Conferência automática, sem IA. O mapa ainda mostra a leitura anterior.</p>${see}</div></div>${updateActions(props)}</section>`
}
/** Warn before refreshing a map with sources from another version. */
export function versionBanner({ coverage, map }: CoverageProps) {
  if (!coverage.check.version) return ''
  const { version } = coverage.check
  return callout({
    icon: 'git-compare',
    html: `<b>O produto agora informa a versão ${esc(version)}.</b><p>Este mapa é da versão ${esc(map.version)}. Cada versão tem o seu mapa.</p>`,
    actionHtml: v2Link({
      href: href('coverage-setup', { version }),
      ...{ label: 'Mapear nova versão', icon: 'scan-search' },
    }),
  })
}

/** What needs attention now, or undefined when the sources are the same. */
export function attention(props: CoverageProps, announcedOnly = false) {
  const { coverage } = props
  if (coverage.problem) return problemBanner(props)
  if (coverage.update.running) return runningBanner(props)
  const version = versionBanner(props)
  if (coverage.pending.length) return version + decisionBanner(props)
  if (announcedOnly ? coverage.announced.length : coverage.check.changes.length)
    return version + changeBanner(props)
  return version || undefined
}

/** The same, and a quiet line when there is nothing to do. */
export function banner(props: CoverageProps) {
  const urgent = attention(props)
  if (urgent) return urgent
  const { map } = props
  const history = v2Link({
    ...{ href: href('coverage-changes'), label: 'Histórico de atualizações', icon: 'history' },
    kind: 'link',
  })
  return callout({
    icon: 'circle-check',
    html: `<b>Nenhuma mudança detectada.</b> A conferência das fontes não usou IA. Última leitura: ${esc(when(map.read).toLowerCase())}.`,
    actionHtml: history,
  })
}

/** Quantities of one screen or module, only the ones that exist. */
export function counts(props: CoverageProps, cases: readonly Case[]) {
  const statuses = cases.map((item) => statusIn(props, item))
  const total = (status: CaseStatus) => statuses.filter((item) => item === status).length
  return {
    tests: statuses.filter(automated).length,
    failed: total('failed'),
    suggestions: total('suggestion'),
    review: total('review'),
    questions: total('question'),
    selected: total('selected'),
    later: total('later'),
  }
}
