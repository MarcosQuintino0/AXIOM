/** One screen or operation of the map with its cases, and the suggestions of a whole module. */
import type { Area, Case, Rule } from '../coverage/model.js'
import { areaMeasure, automated, type CaseStatus } from '../coverage/numbers.js'
import { backLink, esc, href, lucide, v2Link } from '../design/components.js'
import {
  areaHref,
  attention,
  callout,
  caseHref,
  caseList,
  casesIn,
  caseTag,
  type CoverageProps,
  covRow,
  dock,
  group,
  hasLayer,
  heading,
  layerOf,
  list,
  mapHref,
  mathLink,
  measureBox,
  moduleAreas,
  more,
  pick,
  statusIn,
} from './coverage-parts.js'
import { photoForm, photoOrigin, thumbnail } from './coverage-photo.js'

/** Way to the rules used by the map. */
export const libraryButton = () =>
  v2Link({ href: href('coverage-library'), label: 'Biblioteca', icon: 'library-big' })

/** Page for an item that left the map after the link was opened. */
export const missingItem = () =>
  `<div class="v2-cov v2-cov-reader">${backLink(href('coverage'), 'Mapa de cobertura')}${heading('Item não encontrado', 'Ele pode ter saído do mapa na última atualização.')}</div>`

function rulesOf({ map }: CoverageProps, cases: readonly Case[]): Rule[] {
  const ids = new Set(cases.map((item) => item.rule))
  const seen = new Set<string>()
  return map.rules.filter((rule) => {
    const place = `${rule.file}:${rule.section}`
    if (!ids.has(rule.id) || seen.has(place)) return false
    seen.add(place)
    return true
  })
}

/** Documents and code behind the cases of this area. */
function references(props: CoverageProps, area: Area, cases: readonly Case[]) {
  const rules = rulesOf(props, cases).slice(0, 12)
  const rows = rules.map((rule) =>
    covRow({
      ...{ href: href('coverage-rule', { id: rule.id }), icon: 'book-open', title: rule.title },
      detail: rule.section || 'Abrir trecho na Biblioteca',
    }),
  )
  const code = area.file.split(':').slice(1).join(':')
  const file = code
    ? `<div class="v2-cov-file">${lucide('file-code', 18)}<span><b>${esc(code)}</b><small>Arquivo que revelou esta ${area.layer === 'backend' ? 'operação' : 'tela'}</small></span></div>`
    : ''
  const library = v2Link({
    ...{ href: href('coverage-library'), label: 'Abrir Biblioteca', icon: 'library-big' },
    kind: 'link',
  })
  const none = rows.length ? '' : '<p>Sem regra confirmada nas fontes selecionadas.</p>'
  return more(
    `refs-${area.id}`,
    'book-open',
    'Documentação e código relacionados',
    none + rows.join('') + file + library,
  )
}

function intro(props: CoverageProps, area: Area, cases: readonly Case[]) {
  const api = area.layer === 'backend'
  const label = api ? 'Automação desta operação' : 'Automação desta tela'
  const value = areaMeasure(props.coverage.report, area.layer, area.id)
  const photo = props.map.photos[area.id]
  const origin = photo
    ? `<small>${esc(photoOrigin(props, photo))}</small>${photoForm(props, area)}`
    : ''
  const screen = !api && area.path
  return `<div class="v2-cov-intro${screen ? '' : ' v2-cov-plain'}">${screen ? thumbnail(props, area) : ''}<div>${measureBox(label, value)}${mathLink()}</div><div>${origin}${references(props, area, cases)}</div></div>`
}

/** The other side of the same subject, when both layers are in the map. */
function twinOf({ map }: CoverageProps, area: Area) {
  const layer = area.layer === 'backend' ? 'frontend' : 'backend'
  if (!hasLayer(map, layer) || !area.path) return undefined
  return moduleAreas(map, layer, area.module).find((item) => item.path)
}
function cross(props: CoverageProps, area: Area) {
  const twin = twinOf(props, area)
  const api = area.layer === 'backend'
  const side = `<span class="v2-status tone-idle">${lucide(api ? 'braces' : 'monitor', 16)}${api ? 'Backend' : 'Frontend'}</span>`
  const link = twin
    ? v2Link({
        href: areaHref(twin.id),
        label: api ? 'Ver tela relacionada' : 'Ver operação da API',
        ...{ icon: 'arrow-right-left', kind: 'link' },
      })
    : ''
  return `<div class="v2-cov-cross">${side}${link}</div>`
}

const groups: readonly (readonly [string, readonly CaseStatus[]])[] = [
  ['Em revisão', ['review']],
  ['Sugestões para revisar', ['suggestion', 'selected']],
  ['Testes automatizados', ['failed', 'passed', 'automated']],
  ['Para depois', ['later']],
  ['Dúvidas a resolver', ['question']],
]
const risks = { high: 0, medium: 1, low: 2 }

/** Cases by what the person can do with them, with the riskiest first. */
function grouped(props: CoverageProps, cases: readonly Case[], from: string) {
  return groups
    .map(([title, wanted]) => {
      const own = cases
        .filter((item) => wanted.includes(statusIn(props, item)))
        .toSorted((a, b) => risks[a.risk] - risks[b.risk])
      return own.length ? group(title, caseList(props, own, from), own.length) : ''
    })
    .join('')
}

function matrixRow(props: CoverageProps, item: Case) {
  return `<div class="v2-cov-choice">${pick(props, item)}<a class="v2-cov-matrix" href="${esc(caseHref(item.id))}"><b>${esc(item.title)}</b><span>${esc(item.input)}</span><span>${esc(item.expected)}</span>${caseTag(props, item)}${lucide('chevron-right', 18)}</a></div>`
}
/** Cases calculated from the contract: what is sent, what is expected and where it stands. */
function matrix(props: CoverageProps, area: Area, cases: readonly Case[]) {
  const calculated = cases.filter((item) => item.state === 'defined' && item.input)
  if (!calculated.length) return ''
  const head =
    '<div class="v2-cov-matrix v2-cov-matrix-head" aria-hidden="true"><span>Verificação</span><span>Entrada</span><span>Esperado</span><span>Situação</span></div>'
  const note = callout({
    icon: 'braces',
    html: '<b>Limites do contrato</b><p>O AXIOM calcula os casos abaixo diretamente do contrato, sem IA.</p>',
    actionHtml: v2Link({
      href: href('coverage-contract', { id: area.id }),
      ...{ label: 'Ver contrato', icon: 'file-text', kind: 'link' },
    }),
  })
  const rows = calculated.map((item) => matrixRow(props, item))
  return note + group('Casos derivados do contrato', list([head, ...rows]), calculated.length)
}

/** Área: one screen or operation. */
export function coverageArea(props: CoverageProps) {
  const { map, id } = props
  const area = map.areas.find((item) => item.id === id)
  if (!area) return missingItem()
  const cases = casesIn(map, area)
  const table = area.layer === 'backend' ? matrix(props, area, cases) : ''
  const others = table ? cases.filter((item) => item.state === 'question' || !item.input) : cases
  const gone = area.gone
    ? callout({
        ...{ icon: 'triangle-alert', warn: true },
        html: '<b>Esta área não aparece mais nas fontes.</b><p>Os casos ficam aqui até você decidir sobre as regras.</p>',
      })
    : ''
  const body = `${intro(props, area, cases)}${attention(props) ?? ''}${gone}<div class="v2-cov-sticky">${dock(props)}</div>${cross(props, area)}${table}${grouped(props, others, 'area')}`
  return `<div class="v2-cov">${backLink(mapHref(area.layer, area.module), area.module)}${heading(area.name, area.detail, libraryButton())}${body}</div>`
}

/** Revisar sugestões: every case of one module that still waits for a choice. */
export function coverageReview(props: CoverageProps) {
  const { map, params } = props
  const layer = layerOf(params)
  const module = params.get('module') ?? ''
  const areas = moduleAreas(map, layer, module)
  if (!areas.length) return missingItem()
  const cases = areas
    .flatMap((area) => casesIn(map, area))
    .filter((item) => !automated(statusIn(props, item)))
  const title = `${module} · ${layer === 'backend' ? 'API' : 'Telas'}`
  return `<div class="v2-cov">${backLink(mapHref(layer, module), module)}${heading('Revisar sugestões', title)}${attention(props) ?? ''}<div class="v2-cov-sticky">${dock(props)}</div>${grouped(props, cases, 'review')}</div>`
}
