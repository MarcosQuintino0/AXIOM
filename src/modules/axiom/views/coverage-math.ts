/** Como calculamos a cobertura: the numbers of each layer and module, and what they mean. */
import type { Layer } from '../coverage/model.js'
import {
  automated,
  layerMeasure,
  type Measure,
  moduleMeasure,
  percentText,
  productMeasure,
} from '../coverage/numbers.js'
import { backLink, esc, href } from '../design/components.js'
import { plural } from '../format.js'
import { modulesOf } from './coverage-map.js'
import { type CoverageProps, hasLayer, heading, measureBox, statusIn } from './coverage-parts.js'

const layers = [
  ['frontend', 'Telas', 'telas'],
  ['backend', 'API', 'operações'],
] as const satisfies readonly (readonly [Layer, string, string])[]

function layerBlock(props: CoverageProps, [layer, title, words]: (typeof layers)[number]) {
  const { map, coverage } = props
  if (!hasLayer(map, layer)) return ''
  const areas = map.areas.filter((area) => area.layer === layer && area.path)
  const tested = new Set(
    map.cases.filter((item) => automated(statusIn(props, item))).map((item) => item.area),
  )
  const some = areas.filter((area) => tested.has(area.id)).length
  return `<div>${measureBox(title, layerMeasure(coverage.report, layer))}<p>${some} de ${areas.length} ${words} com pelo menos um teste.</p></div>`
}

const together = (first: Measure, second: Measure): Measure => {
  const covered = first.covered + second.covered
  const eligible = first.eligible + second.eligible
  const percent = eligible ? (covered / eligible) * 100 : null
  return { covered, eligible, percent, questions: first.questions + second.questions }
}

function moduleTable(props: CoverageProps) {
  const { report } = props.coverage
  const names = [...new Set(layers.flatMap(([layer]) => modulesOf(props, layer)))]
  const rows = names.map((name) => {
    const screens = moduleMeasure(report, 'frontend', name)
    const api = moduleMeasure(report, 'backend', name)
    const total = together(screens, api)
    const base = total.eligible ? `<small>${total.covered} de ${total.eligible}</small>` : ''
    return `<tr><th scope="row">${esc(name)}</th><td>${percentText(screens)}</td><td>${percentText(api)}</td><td><b>${percentText(total)}</b>${base}</td></tr>`
  })
  return `<table class="v2-cov-table"><caption>Automação por módulo</caption><thead><tr><th scope="col">Módulo</th><th scope="col">Telas</th><th scope="col">API</th><th scope="col">Total</th></tr></thead><tbody>${rows.join('')}</tbody></table>`
}

/** Como calculamos. The map opens the same content in a dialog. */
export function coverageMath(props: CoverageProps) {
  const { coverage } = props
  const total = productMeasure(coverage.report)
  const lead = total.eligible
    ? `<b>${percentText(total)} de cobertura · ${total.covered} de ${plural(total.eligible, 'caso', 'casos')} com automação.</b>`
    : 'Ainda não há casos com regra definida para calcular a cobertura.'
  const questions = total.questions
    ? `<b>${plural(total.questions, 'dúvida', 'dúvidas')} fora da conta.</b> `
    : ''
  const body = `<p>${lead} A conta vale para as fontes incluídas no mapa.</p><div class="v2-cov-layers">${layers.map((item) => layerBlock(props, item)).join('')}</div>${moduleTable(props)}
<h3>O que entra na conta?</h3><p>Cada caso com regra definida conta uma vez. A mesma regra verificada na tela e na API gera dois casos diferentes. Somamos os casos de todas as áreas antes de calcular a porcentagem.</p>
<p>Um caso conta como automatizado quando o teste traz a marca do caso no título ou quando uma pessoa confirmou o vínculo. Um teste que falhou continua automatizado. Selecionar um caso ou pedir uma automação não aumenta a cobertura.</p>
<p>${questions}Dúvidas aguardam uma regra. Casos em revisão mantêm a última regra confirmada até a decisão. Onde falta uma base de cálculo, mostramos “—”.</p>
<h3>O que significa 100%?</h3><p>Todos os casos conhecidos naquele recorte têm automação. Ainda pode haver regras, telas ou caminhos que o mapa não identificou.</p>`
  return `<div class="v2-cov v2-cov-reader">${backLink(href('coverage'), 'Mapa de cobertura')}${heading('Como calculamos a cobertura', '')}<div class="v2-cov-explain" data-dialog-body>${body}</div></div>`
}
