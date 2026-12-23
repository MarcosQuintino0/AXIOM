import type { ProofState } from '../model.js'
import { NEXT } from './gaps.js'
import { chip, endpoint, esc, fold, plural, section } from './html.js'
import { icon, type IconName } from './icons.js'
import { label } from './labels.js'
import type { ApiMap, GapItem, GapKind, RequirementNode, RuleNode } from './model.js'
import { findingGroups } from './render-now.js'
import { attemptOutcomes, sourceOf } from './render-rule.js'
import { nameOf, requirementsOf } from './render-scope.js'

const FEATURED = 3
const TOP = 10

type OpenState = Exclude<ProofState, 'proven'>

/** Failures and doubts come before anything that is only absent. */
const ORDER: OpenState[] = ['failed', 'doubtful', 'missing', 'not-executed']

const GAP_OF: Record<OpenState, GapKind> = {
  failed: 'failing',
  doubtful: 'doubtful',
  missing: 'missing-proof',
  'not-executed': 'missing-proof',
}

interface Highlight {
  tone: 'bad' | 'doubt' | 'gap'
  symbol: IconName
  title: string
  /** Ready HTML. */
  detail: string
  href: string
}

function blockers({ findings }: ApiMap): Highlight[] {
  return findingGroups(findings.filter(({ severity }) => severity === 'blocker')).map((group) => ({
    tone: 'bad',
    symbol: 'cross',
    title: group.length > 1 ? `Bloqueio (${group.length} do mesmo tipo)` : 'Bloqueio',
    detail: esc(group[0]?.message),
    href: 'achados',
  }))
}

const urgency = ({ kind }: GapItem) => (kind === 'failing' ? 0 : kind === 'doubtful' ? 1 : 2)

function fromGap(gap: GapItem): Highlight {
  const looks: Pick<Highlight, 'tone' | 'symbol'>[] = [
    { tone: 'bad', symbol: 'cross' },
    { tone: 'doubt', symbol: 'question' },
    { tone: 'gap', symbol: 'link' },
  ]
  return {
    ...(looks[urgency(gap)] ?? { tone: 'gap', symbol: 'link' }),
    title:
      gap.kind === 'family-gap' ? 'Revisar tipos de teste sem prova' : label('gapKind', gap.kind),
    detail: endpoint(gap.operation),
    href: gap.anchor,
  }
}

/** The worst gap of each operation. The queue already puts the highest risk first. */
function worstGaps({ gaps }: ApiMap): GapItem[] {
  const ordered = [...gaps].sort((left, right) => urgency(left) - urgency(right))
  return [...Map.groupBy(ordered, ({ anchor }) => anchor).values()].flatMap((items) =>
    items.slice(0, 1),
  )
}

function featuredItem({ tone, symbol, title, detail, href }: Highlight) {
  return (
    `<li><a href="#${esc(href)}"><span class="badge ${tone}">${icon(symbol)}</span>` +
    `<span class="featured-text"><strong>${esc(title)}</strong> <span>${detail}</span></span>` +
    `${icon('chevron')}</a></li>`
  )
}

function nothingFeatured({ status }: ApiMap) {
  return status === 'complete'
    ? 'Nenhuma pendência nas entradas informadas.'
    : 'Nenhuma pendência por operação. Consulte os achados e as rodadas antes de decidir.'
}

/** Up to three real pendencies. Blockers and failures are never hidden behind a suggestion. */
export function renderFeatured(map: ApiMap) {
  const items = [...blockers(map), ...worstGaps(map).map(fromGap)]
  const hidden = items.length - FEATURED
  const body = items.length
    ? `<ul class="featured-list">${items.slice(0, FEATURED).map(featuredItem).join('')}</ul>`
    : `<p class="empty">${nothingFeatured(map)}</p>`
  return (
    '<article class="panel featured"><h2>Revisões em destaque</h2>' +
    `<p class="muted">Bloqueios e falhas têm prioridade.</p>${body}` +
    `<p class="more">${hidden > 0 ? `${plural(hidden, 'outra pendência', 'outras pendências')} · ` : ''}` +
    '<a href="#agora">O que fazer agora</a> · <a href="#revisoes">Ver revisões</a></p></article>'
  )
}

interface Review {
  node: RequirementNode
  state: OpenState
  rule: RuleNode | undefined
  operation: { name: string; anchor: string } | null
}

function reviewOf(
  node: RequirementNode,
  rules: RuleNode[],
  operation: Review['operation'],
): Review[] {
  const { state } = node.proof
  if (state === 'proven') return []
  return [
    { node, state, rule: rules.find(({ code }) => code === node.requirement.rule), operation },
  ]
}

function reviewsOf({ operations, semOperacao }: ApiMap): Review[] {
  const everyRule = [...operations.flatMap(({ rules }) => rules), ...semOperacao.rules]
  const found = [
    ...operations.flatMap((operation) =>
      requirementsOf(operation).flatMap((node) =>
        reviewOf(node, operation.rules, { name: nameOf(operation), anchor: operation.anchor }),
      ),
    ),
    ...semOperacao.requirements.flatMap((node) => reviewOf(node, everyRule, null)),
  ]
  return found.sort((left, right) => ORDER.indexOf(left.state) - ORDER.indexOf(right.state))
}

/** Where the proof is read: step, entity and field names, never a value. */
function placeOf({ requirement }: RequirementNode) {
  return [
    `Etapa ${esc(label('step', requirement.step))}`,
    `alvo ${esc(requirement.target)}`,
    ...(requirement.entity ? [`entidade ${esc(requirement.entity)}`] : []),
    `campo ${esc(requirement.field)}`,
  ].join(' · ')
}

function reviewCard({ node, state, rule, operation }: Review) {
  const { requirement, proof, approval } = node
  const terminals = [...attemptOutcomes(node.attempts).keys()].join(', ')
  const pairs: [string, string][] = [
    ['Fonte', rule ? sourceOf(rule) : 'não informada'],
    [
      'Regra',
      `<strong>${esc(requirement.rule)}</strong> ${esc(rule?.title ?? '')}<br>` +
        `<span class="muted">Aprovação: ${esc(approval ? label('approval', approval) : 'não informada')}</span>`,
    ],
    [
      'Evidência',
      `${esc(label('reason', proof.reason))}<br><span class="muted">${placeOf(node)}<br>` +
        `Teste: ${esc(terminals || 'não executado')}</span>`,
    ],
    [
      'Ação recomendada',
      esc(NEXT[GAP_OF[state]]) +
        (operation ? `<br><a href="#${operation.anchor}">Abrir a operação</a>` : ''),
    ],
  ]
  const rows = pairs.map(([term, value]) => `<div><dt>${term}</dt><dd>${value}</dd></div>`)
  return (
    `<article class="review"><h3>${chip('proof', state)} <span>${esc(requirement.id)}</span> ${esc(requirement.condition)}</h3>` +
    `<p>${operation ? endpoint(operation.name) : `<span class="muted">Operação não declarada: ${esc(requirement.operation)}</span>`}</p>` +
    `<dl>${rows.join('')}</dl></article>`
  )
}

function nothingToReview({ summary }: ApiMap) {
  return summary.requirements
    ? 'Todo requisito declarado foi comprovado. Isso não concede aceite nem cobre o que não foi declarado.'
    : 'Nenhum requisito declarado, então não há evidência para revisar.'
}

/** Every requirement without proof, with source, rule, evidence and next step kept apart. */
export function renderReviews(map: ApiMap) {
  const cards = reviewsOf(map).map(reviewCard)
  const rest = cards.slice(TOP)
  return section(
    'revisoes',
    'Revisões',
    (cards.slice(0, TOP).join('') || `<p class="empty">${nothingToReview(map)}</p>`) +
      (rest.length ? fold(`Mais revisões (${rest.length})`, rest.join('')) : '') +
      '<p class="more">Faltas de regra, plano, caso e família ficam em <a href="#lacunas">Lacunas por prioridade</a>.</p>',
    'Requisitos sem comprovação, falhas primeiro. A página mostra o que conferir e não aprova nada.',
  )
}
