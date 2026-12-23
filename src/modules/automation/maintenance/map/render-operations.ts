import { chip, endpoint, esc, facts, fold, list, section } from './html.js'
import { label, symbol } from './labels.js'
import type { ApiMap, CellStatus, FamilyCell, OperationNode } from './model.js'
import { caseLinkText, classificationBlock, riskTag } from './render-gaps.js'
import { renderOperationRules } from './render-rule.js'
import { nameOf, requirementsOf, ruleAnchors, tally } from './render-scope.js'

const CELLS: CellStatus[] = [
  'failed',
  'doubtful',
  'gap',
  'recommended',
  'declared',
  'not-assessed',
  'proven',
  'not-applicable',
]

interface Shared {
  names: Map<string, string>
  anchors: Map<string, string>
}

/** Classes used by the filters. One operation may need more than one kind of attention. */
function flags(node: OperationNode) {
  const states = new Set(requirementsOf(node).map(({ proof }) => proof.state))
  return [
    ...(states.has('failed') || states.has('doubtful') ? ['needs-attention'] : []),
    ...(!states.size || states.has('missing') || states.has('not-executed') ? ['needs-proof'] : []),
    ...(node.rules.length ? [] : ['no-rule']),
  ]
}

function official(node: OperationNode) {
  const rows = node.official.map(
    (row) =>
      `<strong>${esc(row.criterion)}</strong> · revisão ${esc(row.revision)} · ` +
      `${esc(label('approval', row.authority))} · ${row.covered ? 'coberto' : 'sem cobertura'} · ` +
      `execução ${esc(label('execution', row.execution))}`,
  )
  return fold(
    `Cobertura oficial do mapa de produto (${rows.length})`,
    list(rows, 'O mapa de produto não informou critério para esta operação.'),
  )
}

function familyLine(cell: FamilyCell, names: Map<string, string>) {
  const reason = cell.reason
    ? `<br><span class="muted">${cell.contested ? 'Justificativa contestada' : 'Justificativa'}: ${esc(cell.reason)}</span>`
    : ''
  return `<strong>${esc(names.get(cell.family) ?? cell.family)}</strong>${reason}`
}

function families(node: OperationNode, names: Map<string, string>) {
  const groups = CELLS.map((status) => ({
    status,
    cells: node.families.filter((cell) => cell.status === status),
  })).filter(({ cells }) => cells.length)
  const chips = groups.map(({ status, cells }) => chip('cell', status, cells.length)).join(' ')
  const body = groups.map(
    ({ status, cells }) =>
      `<h5>${chip('cell', status)}</h5>${list(
        cells.map((cell) => familyLine(cell, names)),
        '',
      )}`,
  )
  return fold(
    `Famílias de teste <span class="tally">${chips}</span>`,
    body.join('') || '<p class="empty">Nenhuma família avaliada.</p>',
  )
}

function origin(node: OperationNode) {
  const sources = node.sources.map((source) => {
    const place = source.pointer ?? (source.line === null ? '' : 'linha ' + source.line)
    return esc([source.id, source.path, place].filter(Boolean).join(' · '))
  })
  return facts([
    ['Identificadores', esc(node.ids.join(', ') || 'não informados')],
    ['No inventário', node.inInventory ? 'sim' : 'não'],
    ['Risco declarado', esc(node.risk ? label('risk', node.risk) : 'não avaliado')],
    ['Casos', esc(caseLinkText(node))],
    ['Fontes', list(sources, 'Nenhuma fonte do inventário.')],
    ['Clientes da suíte', esc(node.clients.join(', ') || 'não informados')],
    ['Grafias parecidas', esc(node.possibleAliases.join(', ') || 'nenhuma')],
    ['Posição na fila', esc(node.queue.join(', ') || 'fora da fila')],
  ])
}

/** Gaps and questions by kind, collapsed under their total. */
function gaps({ pendencies }: OperationNode) {
  if (!pendencies.length) return '<p class="empty">Nenhuma lacuna ou pergunta registrada.</p>'
  const groups = [...Map.groupBy(pendencies, ({ code }) => code)].map(([code, items]) => {
    const details = items.flatMap(({ detail }) => (detail ? [esc(detail)] : []))
    const title = esc(label('pendency', code))
    return details.length
      ? `<h5>${title} (${details.length})</h5>${list(details, '')}`
      : `<p><strong>${title}</strong></p>`
  })
  return fold(`Lacunas e perguntas (${pendencies.length})`, groups.join(''), 'gaps')
}

function operation(node: OperationNode, { names, anchors }: Shared) {
  const requirements = requirementsOf(node)
  // The anchor sits inside the collapsed content so that following it opens the block.
  const body =
    `<div id="${node.anchor}" class="target" tabindex="-1">` +
    '<h4>Regras, casos e provas desta operação</h4>' +
    (renderOperationRules(node.rules, anchors) ||
      '<p class="empty">Sem regra ligada: nada aqui está protegido por uma regra.</p>') +
    '<h4>O que falta e contexto</h4>' +
    gaps(node) +
    classificationBlock(node) +
    families(node, names) +
    official(node) +
    fold('Origem da operação', origin(node)) +
    '</div>'
  const summary =
    `${endpoint(nameOf(node))}${riskTag(node)} <span class="tally">` +
    (tally(requirements) || '<span class="muted">sem requisito</span>') +
    '</span>'
  return fold(summary, body, ['operation', ...flags(node)].join(' '))
}

/** First meaningful part of the path: prefixes, versions and parameters do not name a resource. */
function resourceOf({ endpoint: name }: OperationNode) {
  if (!name) return 'Sem caminho declarado'
  const parts = name.replace(/^\S+\s+/u, '').split('/')
  return parts.find((part) => part && !/^(?:api|v\d+|[:{].*)$/iu.test(part)) ?? '/'
}

function filters(nodes: OperationNode[]) {
  const total = (flag: string) => nodes.filter((node) => flags(node).includes(flag)).length
  const options: [string, string, number][] = [
    ['f-all', 'Todas', nodes.length],
    ['f-attention', 'Com falha ou dúvida', total('needs-attention')],
    ['f-proof', 'Falta prova', total('needs-proof')],
    ['f-rule', 'Sem regra', total('no-rule')],
  ]
  const inputs = options.map(([id, text, count]) => {
    const state = id === 'f-all' ? ' checked' : count ? '' : ' disabled'
    return `<label><input type="radio" name="filtro" id="${id}"${state}><span>${text} (${count})</span></label>`
  })
  return `<fieldset class="filters"><legend>Mostrar operações</legend>${inputs.join('')}</fieldset>`
}

/** Every operation, including those without rule or requirement, grouped by resource. */
export function renderOperations(map: ApiMap) {
  if (!map.operations.length)
    return section(
      'operacoes',
      'Operações',
      '<p class="empty">Nenhuma operação encontrada no inventário, nos requisitos ou no risco.</p>',
    )
  const shared = {
    names: new Map(map.families.map(({ id, label: name }) => [id, name])),
    anchors: ruleAnchors(map),
  }
  const groups = [...Map.groupBy(map.operations, resourceOf)].map(
    ([name, nodes]) =>
      `<div class="op-group"><h3 class="group">${esc(name)} <span class="muted">${nodes.length}</span></h3>` +
      `${nodes.map((node) => operation(node, shared)).join('')}</div>`,
  )
  return section(
    'operacoes',
    'Operações',
    filters(map.operations) + groups.join(''),
    'Os números ao lado de cada operação contam só os requisitos ligados a ela.',
  )
}

function matrixCell(node: OperationNode, cell: FamilyCell | undefined, family: string) {
  if (!cell)
    return '<td class="muted"><span aria-hidden="true">·</span><span class="sr">não indicada</span></td>'
  const status = esc(label('cell', cell.status))
  return (
    `<td><a class="cell ${cell.status}" href="#${node.anchor}" title="${esc(family)}: ${status}" ` +
    `aria-label="${esc(nameOf(node))}, ${esc(family)}: ${status}">` +
    `<span aria-hidden="true">${esc(symbol('cell', cell.status))}</span></a></td>`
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
  return `<tr><th scope="row"><a href="#${node.anchor}">${endpoint(nameOf(node))}</a>${riskTag(node)}</th>${cells.join('')}</tr>`
}

/** Operation by family, scrolling inside its own focusable region. */
export function renderMatrix(map: ApiMap) {
  if (!map.families.length || !map.operations.length)
    return section(
      'matriz',
      'Matriz de famílias',
      '<p class="empty">Sem arquivo de risco nem requisito, não há famílias para cruzar.</p>',
    )
  const used = new Set(map.operations.flatMap((node) => node.families.map(({ status }) => status)))
  const legend = CELLS.filter((status) => used.has(status)).map((status) => chip('cell', status))
  const head = map.families.map(({ label: name }) => `<th scope="col">${esc(name)}</th>`).join('')
  const rows = map.operations.map((node) => matrixRow(map, node)).join('')
  return section(
    'matriz',
    'Matriz de famílias',
    list([...legend, '<span class="muted">· não indicada</span>'], '', 'legend') +
      '<div class="scroll" role="region" aria-label="Matriz de famílias por operação" tabindex="0">' +
      `<table class="matrix"><thead><tr><th scope="col">Operação</th>${head}</tr></thead><tbody>${rows}</tbody></table></div>`,
    'Cada símbolo leva à operação. “Declarada” é o que o arquivo de risco afirma, sem prova.',
  )
}
