import type { ProofState } from '../model.js'
import { chip, endpoint, esc, facts, fold, list, plural, section } from './html.js'
import { label } from './labels.js'
import type { ApiMap, CaseNode, OperationNode, RequirementNode, RuleNode } from './model.js'
import { renderExecutions, renderTransitions, ruleFacts } from './render-rule.js'

/** Worst state first: it is the reading order of the whole page. */
const STATES: ProofState[] = ['failed', 'doubtful', 'missing', 'not-executed', 'proven']

/** Prefer the endpoint and fall back to the declared operation names. */
export const nameOf = (node: OperationNode) => node.endpoint ?? node.ids.join(', ')

/** List only the requirements of this operation across all of its steps. */
export const requirementsOf = (node: OperationNode): RequirementNode[] =>
  node.rules.flatMap((rule) =>
    rule.cases.flatMap((entry) => entry.steps.flatMap((group) => group.requirements)),
  )

/** Chips with the total of each proof state, only for the states that exist. */
export function tally(nodes: RequirementNode[]) {
  return STATES.flatMap((state) => {
    const total = nodes.filter(({ proof }) => proof.state === state).length
    return total ? [chip('proof', state, total)] : []
  }).join(' ')
}

/** Stable anchor of every rule linked to an operation, used by the general rule section. */
export function ruleAnchors(map: ApiMap): Map<string, string> {
  const codes = [...new Set(map.operations.flatMap(({ rules }) => rules.map(({ code }) => code)))]
  return new Map(codes.sort().map((code, position) => [code, `regra-${position + 1}`]))
}

interface CaseUse {
  node: CaseNode
  operations: OperationNode[]
}

/** Cases of one rule with the operations whose requirements really name them. */
function casesOf(code: string, operations: OperationNode[]): CaseUse[] {
  const found = new Map<string, CaseUse>()
  for (const operation of operations)
    for (const node of operation.rules.find((rule) => rule.code === code)?.cases ?? []) {
      const use = found.get(node.id) ?? { node, operations: [] }
      if (node.steps.length) use.operations.push(operation)
      found.set(node.id, use)
    }
  return [...found.values()]
}

const link = (node: OperationNode) => `<a href="#${node.anchor}">${endpoint(nameOf(node))}</a>`

function caseLine(node: CaseNode) {
  return (
    `<strong>${esc(node.id)}</strong> <span class="muted">${esc(node.spec ?? 'arquivo não ligado pela regra')} · ` +
    `${esc(label('caseState', node.state))}</span>`
  )
}

function unlinkedCases(cases: CaseNode[]) {
  const items = cases.map(
    (node) =>
      caseLine(node) +
      renderTransitions(node) +
      (node.executions.length
        ? renderExecutions(node)
        : '<br><span class="muted">Sem execução na evidência atual</span>'),
  )
  return fold(
    `Casos sem requisito ligado a uma operação (${cases.length})`,
    '<p class="muted">Citam a regra em geral. O resultado deles não conta como prova de nenhuma operação.</p>' +
      list(items, 'Nenhum.'),
  )
}

function linkedCases(uses: CaseUse[]) {
  const items = uses.map(
    ({ node, operations }) =>
      `${caseLine(node)}<br>Requisito em ${operations.map(link).join(', ')}`,
  )
  return fold(`Casos com requisito em operação (${uses.length})`, list(items, 'Nenhum.'))
}

/** Rule as a whole: every linked operation and case, away from the credit of any operation. */
function generalRule(rule: RuleNode, anchor: string, operations: OperationNode[]) {
  const uses = casesOf(rule.code, operations)
  const direct = uses.filter((use) => use.operations.length)
  const loose = uses.filter((use) => !use.operations.length)
  const body =
    `<div id="${anchor}" class="target" tabindex="-1">` +
    ruleFacts(rule) +
    facts([['Operações que citam a regra', list(operations.map(link), 'Nenhuma.')]]) +
    (direct.length ? linkedCases(direct) : '') +
    (loose.length ? unlinkedCases(loose.map(({ node }) => node)) : '') +
    (uses.length ? '' : '<p class="empty">A regra não tem caso de teste ligado.</p>') +
    '</div>'
  const totals =
    `${plural(operations.length, 'operação', 'operações')} · ${plural(uses.length, 'caso', 'casos')}` +
    (loose.length ? `, ${loose.length} sem requisito ligado` : '')
  return fold(
    `<strong>${esc(rule.code)}</strong> ${esc(rule.title)} <span class="muted">${totals}</span>`,
    body,
    'reference',
  )
}

/** Index of rules in general scope. Cases listed here give no credit to an operation. */
export function renderRules(map: ApiMap) {
  const items = [...ruleAnchors(map)].map(([code, anchor]) => {
    const operations = map.operations.filter(({ rules }) => rules.some((r) => r.code === code))
    const rule = operations.flatMap(({ rules }) => rules).find((entry) => entry.code === code)
    return rule ? generalRule(rule, anchor, operations) : ''
  })
  return section(
    'regras',
    'Regras em geral',
    items.join('') || '<p class="empty">Nenhuma regra ligada a uma operação.</p>',
    'Visão de cada regra em toda a suíte. Um caso ligado só à regra não prova, sozinho, que a operação foi testada.',
  )
}

/** Rule that no operation cites, with all its cases as general references. */
export function renderLooseRule(rule: RuleNode) {
  return fold(
    `<strong>${esc(rule.code)}</strong> ${esc(rule.title)}`,
    ruleFacts(rule) +
      (rule.cases.length
        ? unlinkedCases(rule.cases)
        : '<p class="empty">A regra não tem caso de teste ligado.</p>'),
    'reference',
  )
}
