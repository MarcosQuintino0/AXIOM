import { attemptKey } from '../../diagnostics/identity.js'
import type { ProofState } from '../model.js'
import { chip, esc, facts, fold, list, plural, tag } from './html.js'
import { label } from './labels.js'
import type { CaseNode, ExecutionNode, RequirementNode, RuleNode } from './model.js'

/** Repeated reports for the same attempt are inconclusive, even if both report success. */
export function attemptOutcomes(executions: ExecutionNode[]) {
  const attempts = Map.groupBy(executions, ({ attempt }) => attemptKey(attempt))
  const counts = new Map<string, number>()
  for (const records of attempts.values()) {
    const [record] = records
    const outcome =
      records.length === 1 && record
        ? label('execution', record.terminal)
        : 'inconclusiva (registro duplicado)'
    counts.set(outcome, (counts.get(outcome) ?? 0) + 1)
  }
  return counts
}

const URGENCY: Record<ProofState, number> = {
  failed: 0,
  doubtful: 1,
  missing: 2,
  'not-executed': 3,
  proven: 4,
}

const inCase = (node: CaseNode) => node.steps.flatMap(({ requirements }) => requirements)
const inRule = (node: RuleNode) => node.cases.flatMap(inCase)

/** Effects come before fields, and the worst proof comes first inside each kind. */
function weight({ requirement, proof }: RequirementNode) {
  return (requirement.kind === 'effect' ? 0 : 10) + URGENCY[proof.state]
}

const first = (nodes: RequirementNode[]) => Math.min(100, ...nodes.map(weight))

/** Stable reading order: requirements with effects first, nothing linked last. */
function ordered<T>(items: T[], nodesOf: (item: T) => RequirementNode[]): T[] {
  return [...items].sort((left, right) => first(nodesOf(left)) - first(nodesOf(right)))
}

function attemptTitle({ attempt }: ExecutionNode) {
  return `run ${esc(attempt.run)} · repetição ${esc(attempt.repeat)} · nova tentativa ${esc(attempt.retry)}`
}

function phasesOf({ phases }: ExecutionNode) {
  if (!phases.length) return 'Nenhuma fase registrada'
  return phases
    .map(
      ({ phase, status }) => `${esc(label('phase', phase))}: ${esc(label('phaseStatus', status))}`,
    )
    .join(' · ')
}

function execution(entry: ExecutionNode) {
  return (
    `<strong>${attemptTitle(entry)}</strong><br>Teste: ${esc(label('execution', entry.terminal))}` +
    `<br><span class="muted">${phasesOf(entry)}</span>`
  )
}

function judged(entry: RequirementNode['attempts'][number]) {
  const { proof } = entry
  const verdict = proof
    ? `<br>${chip('proof', proof.state)} ${esc(label('reason', proof.reason))} · ${esc(plural(proof.matches, 'comparação', 'comparações'))}`
    : '<br>Tentativa fora do plano desta prova'
  return execution(entry) + verdict
}

/** Collapsed attempts of a case, whatever they prove. */
export function renderExecutions(node: CaseNode) {
  return fold(
    `Execuções do caso (${node.executions.length})`,
    list(node.executions.map(execution), 'Caso sem execução na evidência atual.', 'attempts'),
  )
}

/** State order declared for a case, or nothing when there is none. */
export function renderTransitions(node: CaseNode) {
  const items = node.transitions.map(
    (entry) =>
      `Ordem de estados ${esc(entry.id)} (${esc(entry.target)}.${esc(entry.field)}, ${esc(entry.steps)} passos): ` +
      esc(label('transition', entry.state)),
  )
  return items.length ? list(items, '') : ''
}

function requirementFacts(node: RequirementNode): [string, string][] {
  const { requirement: item, proof, attempts, efficacy } = node
  const terminals = [...new Set(attempts.map(({ terminal }) => label('execution', terminal)))]
  return [
    ['Prova do requisito', `${chip('proof', proof.state)} ${esc(label('reason', proof.reason))}`],
    ...(item.protects ? [['Protege', esc(item.protects)] satisfies [string, string]] : []),
    [
      'O que é comparado',
      `${esc(label('kind', item.kind))} ${esc(item.target)}.${esc(item.field)} na ${esc(label('stage', item.stage))}, ` +
        `valor do tipo ${esc(label('type', item.expectedType))}, ao menos ${esc(plural(item.times, 'vez', 'vezes'))}`,
    ],
    ['Execução', esc(terminals.join(', ') || 'não executada')],
    ['Aprovação da regra', esc(node.approval ? label('approval', node.approval) : 'não informada')],
    [
      'A regra tem algum vínculo revisado no mapa?',
      node.testReview ? 'Sim, confira o caso aplicável' : 'Sem informação',
    ],
    [
      'Eficácia',
      efficacy
        ? `${esc(label('efficacy', efficacy.state))} (${esc(label('reason', efficacy.reason))})`
        : 'não informada',
    ],
    ['Regra e revisão', `${esc(item.rule)} · revisão ${esc(item.revision)}`],
    ...(item.critical
      ? [
          ['Criticidade', 'prova crítica: qualquer mudança exige decisão'] satisfies [
            string,
            string,
          ],
        ]
      : []),
  ]
}

/** One requirement with approval, review, execution, proof and efficacy kept apart. */
export function renderRequirement(node: RequirementNode) {
  const { requirement: item, proof, attempts } = node
  const summary =
    `${chip('proof', proof.state)} ${tag(label('kind', item.kind), item.kind)} ` +
    (item.critical ? tag('crítica') + ' ' : '') +
    `<strong>${esc(item.id)}</strong> ${esc(item.condition)}` +
    (item.mandatory ? '' : ' <span class="muted">(opcional)</span>')
  const body =
    facts(requirementFacts(node)) +
    '<h6>Tentativas</h6>' +
    list(attempts.map(judged), 'Nenhuma tentativa deste caso na execução atual.', 'attempts')
  return fold(summary, body, 'requirement')
}

function renderCase(node: CaseNode) {
  const nodes = inCase(node)
  const steps = ordered(node.steps, ({ requirements }) => requirements).map(
    ({ step, requirements }) =>
      `<h5>${esc(label('step', step))}</h5>` +
      ordered(requirements, (item) => [item])
        .map(renderRequirement)
        .join(''),
  )
  const proven = nodes.filter(({ proof }) => proof.state === 'proven').length
  const body =
    `<p class="muted">${node.spec ? esc(node.spec) : 'Arquivo não ligado pela regra'} · ${esc(label('caseState', node.state))}</p>` +
    steps.join('') +
    renderTransitions(node) +
    renderExecutions(node)
  return fold(
    `Caso <strong>${esc(node.id)}</strong> <span class="muted">${proven} de ${plural(nodes.length, 'requisito provado', 'requisitos provados')}</span>`,
    body,
    'case',
  )
}

function notes(node: RuleNode): [string, string][] {
  return [
    ...(node.gap ? [['Lacuna declarada', esc(node.gap)] satisfies [string, string]] : []),
    ...(node.pending ? [['Pergunta em aberto', esc(node.pending)] satisfies [string, string]] : []),
  ]
}

/** Source of a rule with its revision and path, already escaped. */
export const sourceOf = ({ source }: RuleNode) =>
  `${esc(source.title)} · revisão ${esc(source.revision)}${source.path ? ' · ' + esc(source.path) : ''}`

/** What is true of the rule in the whole suite, including its efficacy. */
export function ruleFacts(node: RuleNode) {
  const efficacy = node.efficacy
    ? `${label('efficacy', node.efficacy.state)} (${node.efficacy.demonstrated} de ${node.efficacy.requirements})`
    : 'não informada'
  return (
    `<p>${esc(node.description)}</p>` +
    facts([['Fonte', sourceOf(node)], ['Eficácia em toda a suíte', esc(efficacy)], ...notes(node)])
  )
}

function scopeNote(node: RuleNode, anchor: string | undefined) {
  const others = node.cases.filter(({ steps }) => !steps.length).length
  if (!others || !anchor) return ''
  return (
    `<p class="scope-note">${plural(others, 'outro caso cita', 'outros casos citam')} esta regra, mas sem requisito ` +
    `ligado a esta operação. Não ${others === 1 ? 'conta' : 'contam'} como prova aqui. ` +
    `<a href="#${anchor}">Ver a regra em geral</a></p>`
  )
}

/** Rule inside one operation: only the cases that a requirement of this operation names. */
function renderRule(node: RuleNode, anchor: string | undefined) {
  const own = node.cases.filter(({ steps }) => steps.length)
  const nodes = inRule(node)
  const proven = nodes.filter(({ proof }) => proof.state === 'proven').length
  const total = nodes.length
    ? `${proven} de ${plural(nodes.length, 'requisito provado', 'requisitos provados')}`
    : 'sem requisito nesta operação'
  const body =
    `<p>${esc(node.description)}</p>` +
    (ordered(own, inCase).map(renderCase).join('') ||
      '<p class="empty">Nenhum requisito desta operação usa esta regra.</p>') +
    scopeNote(node, anchor) +
    facts([['Fonte', sourceOf(node)], ...notes(node)])
  return fold(
    `Regra <strong>${esc(node.code)}</strong> ${esc(node.title)} <span class="muted">${total}</span>`,
    body,
    'rule',
  )
}

/** Rules of one operation, starting with the ones that have an effect to prove. */
export function renderOperationRules(rules: RuleNode[], anchors: Map<string, string>) {
  return ordered(rules, inRule)
    .map((rule) => renderRule(rule, anchors.get(rule.code)))
    .join('')
}
