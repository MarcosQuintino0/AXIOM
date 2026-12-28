/** Entry of the coverage map: its addresses, the block of the main page and the alert on top. */
import type { Coverage } from '../coverage/engine.js'
import { layerMeasure, productMeasure } from '../coverage/numbers.js'
import { blank, esc, href, lucide, sectionTitle, v2Link } from '../design/components.js'
import { plural } from '../format.js'
import type { Workspace } from '../workspace.js'
import { coverageArea, coverageReview } from './coverage-area.js'
import { coverageCase } from './coverage-case.js'
import { coverageChanges } from './coverage-changes.js'
import { coverageContract, coverageLibrary, coverageRule } from './coverage-library.js'
import { coverageMap } from './coverage-map.js'
import { coverageMath } from './coverage-math.js'
import {
  attention,
  type CoverageProps,
  covRow,
  hasLayer,
  layerIcon,
  list,
  mapHref,
  mathLink,
  measureBox,
  miniMeasure,
} from './coverage-parts.js'
import { coverageSelection } from './coverage-plan.js'
import { coverageSetup, coverageWatch } from './coverage-setup.js'
import type { Props, View } from './props.js'

type CoverageView = (props: CoverageProps) => string
const views: ReadonlyMap<string, CoverageView> = new Map([
  ['coverage', coverageMap],
  ['coverage-area', coverageArea],
  ['coverage-review', coverageReview],
  ['coverage-case', coverageCase],
  ['coverage-selection', coverageSelection],
  ['coverage-changes', coverageChanges],
  ['coverage-watch', coverageWatch],
  ['coverage-library', coverageLibrary],
  ['coverage-rule', coverageRule],
  ['coverage-contract', coverageContract],
  ['coverage-math', coverageMath],
])

const unavailable = () =>
  blank({
    icon: 'package',
    title: 'O mapa de cobertura pertence a um produto cadastrado',
    text: 'Cadastre o produto e vincule a pasta local dele.',
    actionHtml: v2Link({ href: href('products'), label: 'Abrir produtos', kind: 'primary' }),
  })

/** Without a map, every address leads to its first step. */
const screen =
  (view: CoverageView | undefined): View =>
  (props) => {
    const { coverage } = props.space
    if (!coverage) return unavailable()
    const { map } = coverage
    return view && map ? view({ ...props, coverage, map }) : coverageSetup({ ...props, coverage })
  }

export const coverageScreens: ReadonlyMap<string, View> = new Map([
  ...[...views].map(([name, view]) => [name, screen(view)] as const),
  ['coverage-setup', screen(undefined)] as const,
])
/** Whether an address belongs to the coverage map. */
export const isCoverageView = (view: string) => coverageScreens.has(view)

function invitation(coverage: Coverage) {
  return blank({
    icon: 'list-tree',
    title: coverage.damaged ? coverage.problem : 'Este produto ainda não tem um mapa',
    text: 'Veja as telas, as operações da API e o que já tem automação. Funciona mesmo sem testes.',
    actionHtml: v2Link({
      ...{ href: href('coverage-setup'), label: 'Mapear produto', icon: 'scan-search' },
      kind: 'primary',
    }),
  })
}

const layers = [
  ['frontend', 'Automação do frontend', 'tela', 'telas'],
  ['backend', 'Automação do backend', 'operação', 'operações'],
] as const

function measures(props: CoverageProps) {
  const { map, coverage } = props
  const { report } = coverage
  const whole = layers.every(([layer]) => hasLayer(map, layer))
  const rows = layers.map(([layer, title, one, many]) => {
    const total = map.areas.filter((area) => area.layer === layer && area.path).length
    const picked = hasLayer(map, layer)
    return covRow({
      ...{ href: mapHref(layer), icon: layerIcon(layer), title },
      detail: picked ? `${plural(total, one, many)} · Versão ${map.version}` : 'Fonte não mapeada',
      asideHtml: picked ? miniMeasure(layerMeasure(report, layer)) : '',
    })
  })
  return `<div class="v2-cov-panel">${measureBox(whole ? 'Produto mapeado' : 'Mapa parcial', productMeasure(report))}${mathLink()}</div>${list(rows)}`
}

/** Mapa de cobertura on the main page, next to the automations. */
export function coverageSection(props: Props) {
  const { coverage } = props.space
  if (!coverage || !props.space.product?.repositories.length) return ''
  const { map } = coverage
  if (!map)
    return `<section class="v2-section v2-cov" aria-label="Mapa de cobertura">${sectionTitle('Mapa de cobertura', undefined)}${invitation(coverage)}</section>`
  const own = { ...props, coverage, map }
  const open = v2Link({
    ...{ href: href('coverage'), label: 'Abrir mapa', icon: 'list-tree', kind: 'soft' },
  })
  return `<section class="v2-section v2-cov" aria-label="Mapa de cobertura">${sectionTitle('Mapa de cobertura', undefined, open)}${attention(own, true) ?? ''}${measures(own)}</section>`
}

/** Short alert of the top line. It only exists when something changed or waits. */
export function coverageAlert({ coverage }: Workspace) {
  if (!coverage?.map) return ''
  const words = () => {
    if (coverage.update.running) return 'Atualizando mapa'
    if (coverage.pending.length) return plural(coverage.pending.length, 'decisão', 'decisões')
    if (coverage.problem) return 'Fontes sem conferência'
    return coverage.announced.length
      ? plural(coverage.announced.length, 'mudança', 'mudanças')
      : undefined
  }
  const label = words()
  if (!label) return ''
  return `<a class="v2-link v2-cov-bell" href="${esc(href('coverage-changes'))}" aria-label="Mapa de cobertura: ${label}">${lucide('bell', 18)}<span>${label}</span></a>`
}
