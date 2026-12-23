import { chip, endpoint, esc, facts, fold, list, section } from './html.js'
import { label } from './labels.js'
import type { ApiMap, FamilyCell, OperationNode } from './model.js'
import { CELLS, modulesOf } from './modules.js'
import { caseLinkText, classificationBlock, riskTag } from './render-gaps.js'
import { renderOperationRules } from './render-rule.js'
import { nameOf, requirementsOf, ruleAnchors, tally } from './render-scope.js'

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
    ['Situação da operação', esc(label('presence', node.presence))],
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

/** Only the selected cell changes in this hypothetical count. No binding is inferred. */
function preview(node: OperationNode, names: Shared['names'], moduleGaps: number) {
  const open = node.families.filter((cell) => cell.status === 'gap')
  if (!open.length) return ''
  const families = open.map(({ family }) => esc(names.get(family) ?? family))
  return fold(
    'Simular o fechamento de uma lacuna',
    '<p>Se uma nova execução comprovar um dos tipos abaixo e nada mais mudar, ' +
      'as lacunas de família passariam a ser:</p>' +
      facts([
        ['Nesta operação', `${open.length} → ${open.length - 1}`],
        ['Neste módulo', `${moduleGaps} → ${moduleGaps - 1}`],
      ]) +
      `<p>Tipos em aberto: ${families.join(', ')}.</p>` +
      '<p class="muted">Esta simulação não cria vínculos, não altera a cobertura nem concede aceite.</p>',
    'gap-preview',
  )
}

function operation(node: OperationNode, { names, anchors }: Shared, moduleGaps: number) {
  const requirements = requirementsOf(node)
  // The anchor sits inside the collapsed content so that following it opens the block.
  const body =
    `<div id="${node.anchor}" class="target" tabindex="-1">` +
    preview(node, names, moduleGaps) +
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
  // The anchor stays inside the group, so that a filter never hides the group that a link opens.
  const groups = modulesOf(map.operations).map(({ anchor, name, nodes }) => {
    const total = nodes
      .flatMap((node) => node.families)
      .filter((cell) => cell.status === 'gap').length
    return (
      `<div class="op-group"><h3 class="group" id="${anchor}">${esc(name)} <span class="muted">${nodes.length}</span></h3>` +
      `${nodes.map((node) => operation(node, shared, total)).join('')}</div>`
    )
  })
  return section(
    'operacoes',
    'Operações',
    filters(map.operations) + groups.join(''),
    'Os números ao lado de cada operação contam só os requisitos ligados a ela.',
  )
}
