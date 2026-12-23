import { endpoint, esc, fold, list, plural, section, tag } from './html.js'
import { label } from './labels.js'
import type { ApiMap, GapItem, OperationNode } from './model.js'

const TOP = 10

/** Risk of one operation in words. A proposal always says "proposto"; colour is not the signal. */
function riskText({ classification }: OperationNode) {
  const { declared, proposed, status } = classification
  if (declared) {
    if (status === 'divergent' && proposed)
      return `risco ${label('risk', declared)} declarado; ${label('risk', proposed)} proposto`
    return declared === 'high' ? 'risco alto' : ''
  }
  return proposed ? `risco ${label('risk', proposed)} (proposto)` : 'risco a definir'
}

/** The label above as a neutral tag, or nothing. */
export function riskTag(node: OperationNode) {
  const text = riskText(node)
  return text ? ' ' + tag(text) : ''
}

/** Proposal, signals and open questions of one operation, collapsed. */
export function classificationBlock({ classification }: OperationNode) {
  const { declared, proposed, status, signals, questions } = classification
  const lines = signals.map(
    (item) => `${esc(item.justification)} <span class="muted">${esc(item.code)}</span>`,
  )
  const summary =
    `Risco: ${esc(declared ? 'declarado ' + label('risk', declared) : 'não declarado')} · ` +
    `${esc(proposed ? label('risk', proposed) + ' (proposto)' : 'sem proposta')} · ` +
    esc(label('riskStatus', status))
  return fold(
    summary,
    list(lines, 'Nenhum sinal.') +
      (questions.length ? '<h5>Perguntas</h5>' + list(questions.map(esc), '') : '') +
      '<p class="muted">A proposta não altera o arquivo de risco nem concede aceite.</p>',
  )
}

/** Case links of one operation in one sentence. */
export function caseLinkText({ links }: OperationNode) {
  const { linked, withoutRequirement, missingFromInventory } = links
  return (
    `${plural(linked, 'caso ligado', 'casos ligados')} · ` +
    `${withoutRequirement.length} sem requisito nesta operação` +
    (missingFromInventory.length
      ? ` · requisitos com caso ausente no inventário: ${missingFromInventory.join(', ')}`
      : '')
  )
}

function operationGaps(items: GapItem[], position: number) {
  const [head] = items
  if (!head) return ''
  const risk = head.level
    ? `risco ${label('risk', head.level)} (${label('basis', head.basis)})`
    : 'risco a definir'
  const lines = items.map(
    (item) =>
      `<strong>${esc(label('gapKind', item.kind))}</strong>: ${esc(item.detail)}<br>` +
      `<span class="muted">Próximo passo: ${esc(item.next)}</span>`,
  )
  return fold(
    `<b>${position}.</b> ${endpoint(head.operation)} ${tag(risk)} ` +
      `<span class="muted">${plural(items.length, 'lacuna', 'lacunas')}</span>`,
    list(lines, '') + `<p><a href="#${esc(head.anchor)}">Abrir a operação</a></p>`,
    'queue-item',
  )
}

/** Open points by operation, highest risk first. */
export function renderGaps({ gaps, summary }: ApiMap) {
  const groups = [...Map.groupBy(gaps, ({ anchor }) => anchor).values()].map((items, position) =>
    operationGaps(items, position + 1),
  )
  const rest = groups.slice(TOP)
  const counts =
    `${plural(summary.operationsWithoutPlan, 'operação sem plano de risco', 'operações sem plano de risco')} · ` +
    `${plural(summary.notAssessedCells, 'célula não avaliada', 'células não avaliadas')} · ` +
    `${plural(summary.requirementsWithoutCase, 'requisito sem caso no inventário', 'requisitos sem caso no inventário')}`
  return section(
    'lacunas',
    'Lacunas por prioridade',
    `<p class="muted">${counts}</p>` +
      (groups.slice(0, TOP).join('') || '<p class="empty">Nenhuma lacuna na fila.</p>') +
      (rest.length ? fold(`Mais operações (${rest.length})`, rest.join('')) : ''),
    'Ordem: risco declarado ou, na falta dele, proposto. Operações sem nenhum dos dois vêm depois do alto.',
  )
}
