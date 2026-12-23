import { cellIcon, chip, endpoint, esc, list, section } from './html.js'
import { icon } from './icons.js'
import { label } from './labels.js'
import type { ApiMap, FamilyCell, OperationNode } from './model.js'
import { cellTotals, type ModuleGroup, modulesOf } from './modules.js'
import { riskTag } from './render-gaps.js'
import { nameOf } from './render-scope.js'

function matrixCell(node: OperationNode, cell: FamilyCell | undefined, family: string) {
  if (!cell) return `<td class="absent">${icon('dash')}<span class="sr">não indicada</span></td>`
  const status = esc(label('cell', cell.status))
  return (
    `<td><a class="cell ${cell.status}" href="#${node.anchor}" title="${esc(family)}: ${status}" ` +
    `aria-label="${esc(nameOf(node))}, ${esc(family)}: ${status}">${cellIcon(cell.status)}</a></td>`
  )
}

function matrixRow(map: ApiMap, node: OperationNode) {
  const cells = map.families.map(({ id, label: name }) =>
    matrixCell(
      node,
      node.families.find((cell) => cell.family === id),
      name,
    ),
  )
  const gaps = node.families.filter(({ status }) => status === 'gap').length
  return (
    `<tr><th scope="row"><a href="#${node.anchor}">${endpoint(nameOf(node))}</a>${riskTag(node)}</th>` +
    `${cells.join('')}<td class="total">${gaps}</td></tr>`
  )
}

function matrixModule(map: ApiMap, { name, nodes }: ModuleGroup) {
  const rows = nodes.map((node) => matrixRow(map, node)).join('')
  return (
    `<tbody><tr class="module-row"><th scope="rowgroup" colspan="${map.families.length + 2}">` +
    `<span>${icon('cube')} <b>${esc(name)}</b></span></th></tr>${rows}</tbody>`
  )
}

/** Operation by family, scrolling inside its own focusable region. */
export function renderMatrix(map: ApiMap) {
  if (!map.families.length || !map.operations.length)
    return section(
      'matriz',
      'Mapa de cobertura',
      '<p class="empty">Sem arquivo de risco nem requisito, não há famílias para cruzar.</p>',
    )
  const legend = cellTotals(map.operations).map(({ status }) => chip('cell', status))
  const absent = `<span class="chip">${icon('dash')} não indicada</span>`
  const head = map.families.map(({ label: name }) => `<th scope="col">${esc(name)}</th>`).join('')
  const bodies = modulesOf(map.operations).map((group) => matrixModule(map, group))
  return section(
    'matriz',
    'Mapa de cobertura',
    `<div class="panel flush">${list([...legend, absent], '', 'legend')}` +
      '<div class="scroll" role="region" aria-label="Matriz de famílias por operação" tabindex="0">' +
      `<table class="matrix"><thead><tr><th scope="col">Operação</th>${head}<th scope="col">Lacunas</th></tr></thead>` +
      `${bodies.join('')}</table></div></div>`,
    'Role a tabela para ver todos os tipos de teste. Abra uma célula para conferir a operação e as tentativas. “Declarada” indica cobertura informada sem prova.',
  )
}
