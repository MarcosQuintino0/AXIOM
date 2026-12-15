import type {
  Delivery,
  Layer,
  MapLayer,
  MapModule,
  ProductReport,
} from '../../../contracts/product-map.js'
import { escapeHtml } from '../../dashboard/html.js'
import {
  basisLegend,
  coverageBar,
  coverageRatio,
  coverageStripe,
  coverageValue,
  executionAlerts,
  executionLegend,
} from './counts.js'
import { componentRevisions, scopeNotice } from './delivery.js'
import { icon, logo, moduleIcon } from './icons.js'
import { areaDetail } from './rows.js'
import { stylesheet } from './style.js'

export { printProductMap } from './print.js'

const layers = ['frontend', 'backend'] as const
const labels = {
  frontend: { name: 'Frontend', areas: 'Telas' },
  backend: { name: 'Backend', areas: 'Operações' },
}

interface ModuleLink {
  id: string
  module: MapModule
  counterpart: string | undefined
}

function moduleId(layer: Layer, index: number): string {
  return `${layer}-${index + 1}`
}

function moduleLinks(layer: MapLayer, other: MapLayer): ModuleLink[] {
  const corresponding = new Map(
    other.modules.map(({ name }, index) => [name, moduleId(other.layer, index)]),
  )
  return layer.modules.map((module, index) => ({
    id: moduleId(layer.layer, index),
    module,
    counterpart: corresponding.get(module.name),
  }))
}

function mapLink(layer: Layer, href: string, attributes = ''): string {
  return `<a href="#${href}"${attributes}>${icon(layer)}${labels[layer].name}</a>`
}

function layerNavigation(layer: Layer, modules: ModuleLink[]): string {
  const links = layers.map((target) => {
    if (target === layer) return mapLink(target, target, ' aria-current="page"')
    const peers = modules.map(({ id, counterpart }) =>
      counterpart ? mapLink(target, counterpart, ` data-when="${id}"`) : '',
    )
    return mapLink(target, target, ' class="fallback"') + peers.join('')
  })
  return `<nav aria-label="Automação" class="nav">${links.join('')}</nav>`
}

function choice({ id, module }: ModuleLink, selected: boolean): string {
  const warning = executionAlerts(module)
  const miniature = module.eligible ? `${coverageRatio(module)} critérios` : ''
  const valueClass = module.percent === null ? ' class="empty-value"' : ''
  return `<a href="#${id}" class="module ${selected ? 'selected-choice' : 'other-choice'}"${selected ? ' aria-current="location"' : ''}>
    <span class="nrow"><span class="lhs">${moduleIcon(module.name)}<b>${escapeHtml(module.name)}</b></span><strong${valueClass}>${coverageValue(module)}</strong></span>
    ${coverageBar(module)}<small class="mini">${miniature}${warning ? ` <span class="danger">${miniature ? '· ' : ''}${warning}</span>` : ''}</small></a>`
}

function sidebar(modules: ModuleLink[]): string {
  if (!modules.length) return '<p class="no-modules">Nenhum módulo catalogado nesta camada.</p>'
  const items = modules.map(
    (link) =>
      `<li class="module-choice" data-module="${link.id}">${choice(link, false)}${choice(link, true)}</li>`,
  )
  return `<nav class="modules" aria-label="Módulos"><h2>Módulos</h2><ul>${items.join('')}</ul></nav>`
}

function verificationDetails(module: MapModule, layer: Layer): string {
  const basis = module.approved === 1 ? 'critério aprovado' : 'critérios aprovados'
  const verification = module.approved
    ? `Verificação atual concluída em ${module.verified} de ${module.approved} ${basis}.`
    : 'Sem critérios aprovados para verificar.'
  return `<div class="module-footer"><details class="verification"><summary>${icon('info')}Verificação atual</summary>
    <p>${verification}</p><p>Inclui verificações manuais e automatizadas com resultado conclusivo, mesmo quando há falhas ou resultados divergentes.</p></details>
    <p class="print-verification">${verification}</p><a class="print-back" href="#${layer}">Voltar aos módulos</a></div>`
}

function modulePanel({ id, module, counterpart }: ModuleLink, layer: Layer): string {
  const subtitle = module.eligible
    ? `${coverageRatio(module)} critérios automatizados`
    : 'Sem critérios aprovados para automação'
  const valueClass = module.percent === null ? ' empty-value' : ''
  const legend = basisLegend(module) + executionLegend(module)
  const areas = module.areas.map(areaDetail).join('')
  return `<article class="detail module-panel${counterpart ? ' has-counterpart' : ''}" id="${id}" tabindex="-1">
    <a class="back" href="#${layer}">${icon('left')}Módulos</a>
    <div class="intro"><div><h2>${escapeHtml(module.name)}</h2><p>${subtitle}</p></div>
    <b class="pct${valueClass}">${coverageValue(module)}</b></div>${coverageStripe(module)}
    <div class="legend">${legend}</div><div class="listhead"><h3>${labels[layer].areas}</h3>
    ${areas ? '<small>Abra para ver os testes</small>' : ''}</div>
    ${areas || '<p class="no-areas">Nenhum item catalogado neste módulo.</p>'}
    ${verificationDetails(module, layer)}</article>`
}

const methodology = `<p>Dividimos os critérios aprovados para automação que têm uma verificação automatizada revisada pelo total de critérios aprovados para automação. Cada critério conta uma vez. Arredondamos para o inteiro mais próximo.</p>
  <p>Uma falha na execução mantém a cobertura quando o teste verificou o comportamento. As regras em dúvida ficam fora do cálculo. Sem critérios aprovados para automação, o módulo fica “Sem base”.</p>`

function footer(layer: MapLayer, explanation: string, notice: string): string {
  const count = layer.modules.length
  return `<footer class="foot"><details class="explain"><summary>${icon('info')}Como calculamos a cobertura?</summary>
    ${explanation}</details><div><small>${labels[layer.layer].name} · ${count} ${count === 1 ? 'módulo' : 'módulos'}</small>${notice}</div></footer>`
}

function mapLayer(
  layer: MapLayer,
  modules: ModuleLink[],
  { delivery, notice }: { delivery: Delivery; notice: string },
  initial: boolean,
): string {
  const name = layer.layer
  const product = `${delivery.product} ${delivery.version}`
  const scope = [delivery.organization, delivery.environment, delivery.profile].join(' · ')
  const revisions = componentRevisions(delivery)
  const explanation =
    methodology + (revisions ? `<p>Revisões dos componentes · ${revisions}</p>` : '')
  return `<div class="view ${name}${initial ? ' initial' : ''}" id="${name}" tabindex="-1">
    <header><div class="wrap"><div class="brandline"><div class="brand">${logo}QA Intelligence</div>
    <span class="product">${escapeHtml(product)}</span></div>${layerNavigation(name, modules)}</div></header>
    <main class="wrap"><div class="start"><h1>Cobertura por módulo</h1><div class="scope">${escapeHtml(scope)}${notice}</div>
    <span class="print-product">${escapeHtml(product)}</span></div>
    <div class="layout"><div>${sidebar(modules)}<section class="print-method"><h2>Como ler os números</h2>${explanation}</section></div>
    ${modules.length ? `<div class="panels">${modules.map((link) => modulePanel(link, name)).join('')}</div>` : ''}</div>
    ${footer(layer, explanation, notice)}</main></div>`
}

function navigationRules(modules: ModuleLink[]): string {
  return modules
    .map(
      ({ id }) => `.view:has(#${id}:target) [data-when="${id}"]{display:flex}
    .view:has(#${id}:target) [data-module="${id}"] .selected-choice{display:block}
    .view:has(#${id}:target) [data-module="${id}"] .other-choice{display:none}`,
    )
    .join('\n')
}

/** Render a self-contained, deterministic HTML report that uses only native browser navigation. */
export function renderProductMap(report: ProductReport, layer: Layer): string {
  const frontend = moduleLinks(report.frontend, report.backend)
  const backend = moduleLinks(report.backend, report.frontend)
  const context = { delivery: report.delivery, notice: scopeNotice(report.scope) }
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
  <title>QA Intelligence | Cobertura · ${labels[layer].name}</title>
  <style>${stylesheet}\n@media screen{${navigationRules([...frontend, ...backend])}}</style></head>
  <body>${mapLayer(report.frontend, frontend, context, layer === 'frontend')}
  ${mapLayer(report.backend, backend, context, layer === 'backend')}</body></html>`
}
