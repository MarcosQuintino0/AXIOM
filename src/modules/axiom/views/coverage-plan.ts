/** Automatizar casos selecionados: the selection and the requests already made from it. */
import { briefOf, requestedCases } from '../coverage/brief.js'
import type { AutomationRequest, Case } from '../coverage/model.js'
import { automated, selectable } from '../coverage/numbers.js'
import { planStamp } from '../coverage/stamps.js'
import { backLink, esc, href, lucide, v2Link } from '../design/components.js'
import { plural, when } from '../format.js'
import {
  areaOf,
  attention,
  callout,
  caseHref,
  caseTag,
  type CoverageProps,
  covRow,
  group,
  heading,
  list,
  mapForm,
  more,
  softForm,
  statusIn,
} from './coverage-parts.js'

function chosenRow(props: CoverageProps, item: Case) {
  const area = areaOf(props, item)
  const row = covRow({
    ...{ href: caseHref(item.id, 'selection'), title: item.title },
    detail: `${area?.module ?? ''} · ${area?.name ?? ''}. ${item.expected}`,
    asideHtml: selectable(statusIn(props, item)) ? '' : caseTag(props, item),
  })
  const drop = softForm(props, {
    ...{ op: 'coverage-drop', id: item.id, label: 'Retirar', icon: 'minus', kind: 'link' },
    name: `Retirar ${item.title}`,
  })
  return `<div class="v2-cov-choice">${row}<div class="v2-cov-drop">${drop}</div></div>`
}

function selection(props: CoverageProps, chosen: Case[]) {
  if (!chosen.length)
    return callout({
      icon: 'list-checks',
      html: '<b>Nenhum caso selecionado.</b><p>Marque os casos no mapa. A seleção fica guardada neste computador.</p>',
      actionHtml: v2Link({ href: href('coverage'), label: 'Abrir mapa', kind: 'primary' }),
    })
  const layers = [
    ['frontend', 'Telas'],
    ['backend', 'API'],
  ] as const
  const lists = layers.map(([layer, title]) => {
    const own = chosen.filter((item) => areaOf(props, item)?.layer === layer)
    if (!own.length) return ''
    return group(title, list(own.map((item) => chosenRow(props, item))), own.length)
  })
  const blocked = chosen.filter((item) => !selectable(statusIn(props, item))).length
  const note = blocked
    ? callout({
        ...{ icon: 'triangle-alert', warn: true },
        html: `<b>${plural(blocked, 'caso ficará', 'casos ficarão')} fora do pedido.</b> A regra está em revisão ou o caso já tem um teste.`,
      })
    : ''
  const fields = { seen: planStamp(props.map, props.coverage.tests) }
  const ask = mapForm(props, {
    ...{ op: 'coverage-request', id: '', icon: 'play', kind: 'primary' },
    ...{ label: 'Criar pedido de automação', fields },
  })
  const clear = softForm(props, {
    ...{ op: 'coverage-clear', id: '', label: 'Limpar seleção', kind: 'link', fields },
  })
  return `${lists.join('')}${note}<div class="v2-cov-actions">${ask}${clear}</div><p class="v2-fine">O pedido fica gravado neste computador. Nada é enviado, e nenhum arquivo do produto ou dos testes é alterado.</p>`
}

function requestCard(props: CoverageProps, item: AutomationRequest) {
  const cases = requestedCases(props.map, item)
  const done = cases.filter((entry) => automated(statusIn(props, entry))).length
  const gone = item.cases.length - cases.length
  const brief = `brief-${item.id}`
  const missing = gone
    ? `<p>${plural(gone, 'caso não está', 'casos não estão')} mais no mapa.</p>`
    : ''
  const rows = cases.map((entry) =>
    covRow({
      ...{ href: caseHref(entry.id, 'selection'), title: entry.title, detail: entry.expected },
      asideHtml: caseTag(props, entry),
    }),
  )
  const words = esc(briefOf(props.coverage.productName, props.map, item))
  const text = more(
    `text-${item.id}`,
    'file-text',
    'Texto do pedido',
    `<pre class="v2-cov-brief" id="${esc(brief)}" tabindex="0">${words}</pre>`,
  )
  const label = `${plural(item.cases.length, 'caso', 'casos')} · ${when(item.created)} · ${done} de ${cases.length} com teste`
  const copy = `<button type="button" class="v2-btn v2-primary" data-copy="${esc(brief)}">${lucide('copy', 16)}Copiar pedido</button>`
  const file = v2Link({
    href: href('coverage-request', { id: item.id, version: props.map.version }),
    ...{ label: 'Baixar arquivo', icon: 'file-text' },
  })
  return more(
    `request-${item.id}`,
    'clipboard-list',
    label,
    `${missing}<div class="v2-cov-actions">${copy}${file}</div>${list(rows)}${text}`,
  )
}

function requests(props: CoverageProps) {
  const { requests: made } = props.map
  if (!made.length) return ''
  const how =
    '<p>O texto original fica guardado. A lista mostra como estão os casos hoje. Leve o texto do pedido para a sessão que cria os testes. Cada caso tem uma marca, como <code>[AX-0000000000]</code>. Com a marca no título do teste, o mapa reconhece a automação na próxima leitura.</p>'
  const cards = made.map((item) => requestCard(props, item)).join('')
  return group(
    'Pedidos de automação',
    `${how}<div class="v2-cov-list v2-cov-history">${cards}</div>`,
    made.length,
  )
}

/** Automatizar casos selecionados. */
export function coverageSelection(props: CoverageProps) {
  const { map, coverage } = props
  const chosen = map.plan.flatMap((id) => coverage.caseOf(id) ?? [])
  return `<div class="v2-cov v2-cov-reader">${backLink(href('coverage'), 'Mapa de cobertura')}${heading('Automatizar casos selecionados', `Versão ${map.version}`)}${attention(props) ?? ''}${selection(props, chosen)}${requests(props)}</div>`
}
