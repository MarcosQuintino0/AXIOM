/** Mapa de cobertura: modules, screens or operations of one version, and how much is automated. */
import { type Area, type Case, fold, type Layer, unplacedModule } from '../coverage/model.js'
import {
  areaMeasure,
  layerMeasure,
  moduleMeasure,
  percentText,
  productMeasure,
} from '../coverage/numbers.js'
import { backLink, esc, href, lucide, v2Link } from '../design/components.js'
import { plural } from '../format.js'
import {
  areaHref,
  banner,
  callout,
  casesIn,
  counts,
  type CoverageProps,
  covRow,
  findIn,
  hasLayer,
  heading,
  layerIcon,
  layerOf,
  layerParam,
  list,
  mapHref,
  mathLink,
  measureBox,
  miniMeasure,
  moduleAreas,
  tag,
} from './coverage-parts.js'

const layerName = (layer: Layer) => (layer === 'backend' ? 'API' : 'Telas')
const areaWords = (layer: Layer): [string, string] =>
  layer === 'backend' ? ['operação', 'operações'] : ['tela', 'telas']

/** Modules by name, with the rules that have no place at the end. */
export function modulesOf({ map }: CoverageProps, layer: Layer) {
  const names = new Set(map.areas.filter((area) => area.layer === layer).map((area) => area.module))
  return [...names].toSorted(
    (a, b) =>
      Number(a === unplacedModule) - Number(b === unplacedModule) || a.localeCompare(b, 'pt-BR'),
  )
}

/** The switch between the screens and the API. */
function layers(layer: Layer, module: string) {
  const item = (value: Layer) =>
    `<a href="${esc(mapHref(value, module))}"${value === layer ? ' aria-current="page"' : ''}>${lucide(layerIcon(value), 18)}${layerName(value)}</a>`
  return `<nav class="v2-cov-seg" aria-label="Camada do produto">${item('frontend')}${item('backend')}</nav>`
}

const filters = [
  ['', ''],
  ['new', 'Com sugestões'],
  ['review', 'Em revisão'],
  ['ask', 'Com dúvidas'],
  ['plan', 'Selecionados'],
  ['tested', 'Com testes'],
] as const

function tools(props: CoverageProps, layer: Layer, module: string) {
  const words = (props.params.get('q') ?? '').slice(0, 100)
  const show = props.params.get('show') ?? ''
  const all = layer === 'backend' ? 'Todas as operações' : 'Todas as telas'
  const option = ([value, label]: (typeof filters)[number]) =>
    `<option value="${value}"${value === show ? ' selected' : ''}>${label || all}</option>`
  const hidden = Object.entries({ view: 'coverage', layer: layerParam(layer), module })
    .map(([name, value]) => `<input type="hidden" name="${name}" value="${esc(value)}">`)
    .join('')
  return `<form class="v2-cov-tools" method="get" action="./" role="search" ${findIn('v2-cov-results', props)}>${hidden}<label class="v2-cov-query">${lucide('search', 18)}<input type="search" name="q" maxlength="100" value="${esc(words)}" aria-label="Buscar no mapa" placeholder="Buscar em todos os módulos"></label><select name="show" aria-label="Filtrar" data-go>${filters.map(option).join('')}</select><noscript><button class="v2-btn v2-outline" type="submit">Buscar</button></noscript></form>`
}

type Counts = ReturnType<typeof counts>
const passes = (show: string, own: Counts) => {
  const wanted: Record<string, number> = {
    ...{ new: own.suggestions, review: own.review, ask: own.questions },
    ...{ plan: own.selected, tested: own.tests },
  }
  return !show || !!wanted[show]
}

function countTags(own: Counts) {
  const items = [
    own.failed &&
      tag(
        'fail',
        'circle-x',
        `${plural(own.failed, 'falha', 'falhas')} em ${plural(own.tests, 'teste', 'testes')}`,
      ),
    own.suggestions &&
      tag('accent', 'list-checks', plural(own.suggestions, 'sugestão', 'sugestões')),
    own.review && tag('warn', 'clock', `${own.review} em revisão`),
    own.questions && tag('warn', 'circle-help', plural(own.questions, 'dúvida', 'dúvidas')),
    own.selected && tag('pass', 'clipboard-check', `${own.selected} na seleção`),
    own.later && !own.suggestions && tag('idle', 'clock', 'Para depois'),
  ].filter(Boolean)
  return items.length ? `<span class="v2-cov-counts">${items.join('')}</span>` : ''
}

const searched = (area: Area, cases: readonly Case[]) =>
  fold([area.name, area.module, area.detail, ...cases.map((item) => item.title)].join(' '))

function results(props: CoverageProps, layer: Layer, module: string) {
  const { map, coverage, params } = props
  const words = fold((params.get('q') ?? '').slice(0, 100))
  const show = params.get('show') ?? ''
  const { report } = coverage
  const rows = map.areas.flatMap((area) => {
    if (area.layer !== layer || (!words && area.module !== module)) return []
    const cases = casesIn(map, area)
    const own = counts(props, cases)
    if ((words && !searched(area, cases).includes(words)) || !passes(show, own)) return []
    const place = words ? `${area.module} · ` : ''
    return [
      covRow({
        ...{ href: areaHref(area.id), icon: layerIcon(layer), title: area.name },
        detail: place + area.detail + (area.gone ? ' · Não aparece mais nas fontes' : ''),
        asideHtml: countTags(own) + miniMeasure(areaMeasure(report, layer, area.id)),
      }),
    ]
  })
  if (rows.length) return list(rows)
  return callout({
    icon: 'search',
    html: `<b role="status">${words || show ? 'Nenhum resultado para esta busca.' : 'Nada foi localizado nesta camada.'}</b>`,
    actionHtml: v2Link({ href: mapHref(layer, module), label: 'Limpar filtros', kind: 'link' }),
  })
}

function moduleLinks(props: CoverageProps, layer: Layer, current: string) {
  const { report } = props.coverage
  const link = (name: string) => {
    const value = moduleMeasure(report, layer, name)
    const label = value.eligible
      ? `${value.covered} de ${value.eligible} automatizados`
      : 'Sem casos definidos'
    return `<a href="${esc(mapHref(layer, name))}"${name === current ? ' aria-current="page"' : ''}>${lucide(name === current ? 'folder-open' : 'folder', 18)}<span>${esc(name)}</span><small aria-label="${label}">${percentText(value)}</small></a>`
  }
  return `<nav class="v2-cov-modules" aria-label="Módulos"><strong>Módulos</strong>${modulesOf(props, layer).map(link).join('')}</nav>`
}

function moduleHead(props: CoverageProps, layer: Layer, module: string) {
  const cases = moduleAreas(props.map, layer, module).flatMap((area) => casesIn(props.map, area))
  const own = counts(props, cases)
  const facts = [
    own.tests && plural(own.tests, 'teste automatizado', 'testes automatizados'),
    plural(own.suggestions, 'sugestão', 'sugestões'),
    own.review && `${own.review} em revisão`,
    own.questions && plural(own.questions, 'dúvida', 'dúvidas'),
  ].filter(Boolean)
  const review = own.suggestions
    ? v2Link({
        href: href('coverage-review', { layer: layerParam(layer), module }),
        ...{ label: 'Revisar sugestões', icon: 'list-checks' },
        kind: props.coverage.check.changes.length ? 'outline' : 'primary',
      })
    : ''
  return `<div class="v2-cov-section"><div><h2>${esc(module)}</h2><p>${facts.join(' · ')}</p></div>${review}</div>`
}

function foot({ map }: CoverageProps) {
  const chosen =
    map.plan.length || map.requests.length
      ? v2Link({
          href: href('coverage-selection'),
          ...{
            label: map.plan.length
              ? `Ver seleção (${map.plan.length})`
              : 'Ver pedidos de automação',
            icon: 'list-checks',
            kind: 'link',
          },
        })
      : ''
  const gaps = map.gaps.length
    ? `<details class="v2-cov-more" id="coverage-gaps"><summary>${lucide('file-question', 18)}<span>${plural(map.gaps.length, 'aviso', 'avisos')} sobre a leitura das fontes</span>${lucide('chevron-down', 18)}</summary><ul>${map.gaps.map((gap) => `<li>${esc(gap)}</li>`).join('')}</ul></details>`
    : ''
  const library = v2Link({
    ...{ href: href('coverage-library'), label: 'Consultar Biblioteca', icon: 'book-open' },
    kind: 'link',
  })
  const history = v2Link({
    ...{ href: href('coverage-changes'), label: 'Histórico de atualizações', icon: 'history' },
    kind: 'link',
  })
  const sources = v2Link({
    ...{ href: href('coverage-setup'), label: 'Escolher fontes', icon: 'list-filter' },
    kind: 'link',
  })
  return `<div class="v2-cov-foot">${library}${chosen}${history}${sources}</div>${gaps}`
}

/** The three numbers of the page: the product, the layer and the module on screen. */
function summary({ coverage, map }: CoverageProps, layer: Layer, module: string) {
  const { report } = coverage
  const whole = hasLayer(map, 'frontend') && hasLayer(map, 'backend')
  const boxes = [
    measureBox(whole ? 'Produto mapeado' : 'Mapa parcial', productMeasure(report)),
    measureBox(layerName(layer), layerMeasure(report, layer)),
    measureBox(`${module} · ${layerName(layer)}`, moduleMeasure(report, layer, module)),
  ]
  return `<div class="v2-cov-summary">${boxes.join('')}${mathLink()}</div>`
}

/** Mapa de cobertura. */
export function coverageMap(props: CoverageProps) {
  const { map, params } = props
  const layer = !params.has('layer') && !hasLayer(map, 'frontend') ? 'backend' : layerOf(params)
  const names = modulesOf(props, layer)
  const asked = params.get('module') ?? ''
  const module = names.find((name) => name === asked) ?? names[0] ?? ''
  const total = map.areas.filter((area) => area.layer === layer && area.path).length
  const loaded = hasLayer(map, layer) && names.length > 0
  const size = loaded
    ? `${plural(total, ...areaWords(layer))} em ${plural(names.length, 'módulo', 'módulos')}`
    : 'Fonte pendente'
  const head =
    backLink(href('home'), 'Painel') +
    heading(
      'Mapa de cobertura',
      `${layer === 'backend' ? 'Backend' : 'Frontend'} · ${size} · Versão ${map.version}`,
      layers(layer, asked),
    )
  if (!loaded) {
    const missing = hasLayer(map, layer)
      ? 'As fontes selecionadas não mostram nada nesta camada.'
      : 'Essa fonte não foi selecionada para o mapeamento.'
    const setup = v2Link({ href: href('coverage-setup'), label: 'Escolher fontes' })
    const html = `<b>${missing}</b>`
    return `<div class="v2-cov">${head}${callout({ icon: 'file-question', html, actionHtml: setup })}</div>`
  }
  const body = `<div class="v2-cov-body">${moduleHead(props, layer, module)}${tools(props, layer, module)}<div id="v2-cov-results">${results(props, layer, module)}</div>${foot(props)}</div>`
  return `<div class="v2-cov">${head}${banner(props)}${summary(props, layer, module)}<div class="v2-cov-layout">${moduleLinks(props, layer, module)}${body}</div></div>`
}
