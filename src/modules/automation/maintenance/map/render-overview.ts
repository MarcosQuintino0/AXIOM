import { attemptKey } from '../../diagnostics/identity.js'
import { esc, facts, fold, plural } from './html.js'
import { icon } from './icons.js'
import { label } from './labels.js'
import type { ApiMap, CaseNode, RequirementNode } from './model.js'
import { renderModules } from './render-modules.js'
import { renderFeatured } from './render-reviews.js'
import { requirementsOf } from './render-scope.js'
import { waves } from './waves.js'

const allRequirements = ({ operations, semOperacao }: ApiMap): RequirementNode[] => [
  ...operations.flatMap(requirementsOf),
  ...semOperacao.requirements,
]

/** Sentence about critical requirements, or an empty text when none was marked. */
function criticalText(map: ApiMap) {
  const critical = allRequirements(map).filter(({ requirement }) => requirement.critical)
  const proven = critical.filter(({ proof }) => proof.state === 'proven').length
  const total = critical.length
  if (!total) return ''
  if (proven < total)
    return `${proven} de ${plural(total, 'requisito crítico comprovado', 'requisitos críticos comprovados')}.`
  return total === 1
    ? 'O único requisito crítico foi comprovado.'
    : `Todos os ${total} requisitos críticos foram comprovados.`
}

/** The check mark needs every declared requirement proven. Zero requirements is not a success. */
function verdict(map: ApiMap): { good: boolean; text: string } {
  const { requirements, proofs } = map.summary
  if (!requirements)
    return { good: false, text: 'Nenhum requisito declarado. Não há o que comprovar.' }
  const good = proofs.proven === requirements
  const all = good
    ? 'Todos os requisitos declarados foram comprovados.'
    : 'Ainda há requisitos sem comprovação.'
  return { good, text: criticalText(map) || all }
}

function openProofs({ summary: { proofs } }: ApiMap) {
  const parts: [number, string][] = [
    [proofs.failed, 'com falha'],
    [proofs.doubtful, 'em dúvida'],
    [proofs.missing + proofs['not-executed'], 'sem prova'],
  ]
  return parts.flatMap(([total, text]) => (total ? [`${total} ${text}`] : [])).join(' · ')
}

function highlight(map: ApiMap) {
  const { good, text } = verdict(map)
  const open = openProofs(map)
  return (
    `<article class="panel highlight">${waves()}<div class="highlight-text"><h2>Requisitos comprovados</h2>` +
    `<p class="score"><b>${map.summary.proofs.proven}</b> <span>/ ${map.summary.requirements}</span></p>` +
    `<p class="note${good ? ' good' : ''}">${icon(good ? 'check' : 'alert')}<span>${text}</span></p>` +
    `${open ? `<p class="open-proofs">${open}</p>` : ''}` +
    '<p class="fine">Só entram na conta os requisitos declarados.</p></div></article>'
  )
}

/** Identifiers and hashes that support an audit but do not help a first reading. */
function technical({ project, delivery }: ApiMap) {
  const { evidence, inventory, runs } = delivery
  const pairs: [string, string][] = [['Projeto', esc(project)]]
  if (evidence)
    pairs.push(
      ['Evidência', esc(evidence.id)],
      ['Entrega', esc(evidence.delivery)],
      ['Revisão do teste', esc(evidence.testRevision)],
    )
  if (runs.length) pairs.push(['Execuções (run)', esc(runs.join(', '))])
  if (inventory)
    pairs.push(
      ['Versão no inventário', esc(inventory.version)],
      ['Produto e ambiente', esc(`${inventory.product} · ${inventory.environment}`)],
      ['Perfil', esc(inventory.profile)],
      [
        'Componentes',
        esc(
          Object.entries(inventory.components)
            .map(([name, version]) => `${name} ${version}`)
            .join(' · ') || 'não informados',
        ),
      ],
    )
  return fold('Identificação técnica', facts(pairs), 'tech')
}

/** Cases cited by any rule or requirement of the map, once each. */
function casesOf({ operations, semOperacao }: ApiMap): CaseNode[] {
  const rules = [...operations.flatMap(({ rules: own }) => own), ...semOperacao.rules]
  const cases = rules.flatMap((rule) => rule.cases)
  return [...new Map(cases.map((node) => [node.id, node])).values()]
}

function outcomes(cases: CaseNode[]) {
  const attempts = new Map(
    cases.flatMap(({ executions }) =>
      executions.map(({ attempt, terminal }) => [attemptKey(attempt), terminal] as const),
    ),
  )
  const groups = [...Map.groupBy(attempts.values(), (terminal) => terminal)]
  return groups.map(([terminal, items]) => `${label('execution', terminal)} · ${items.length}`)
}

function metric(value: number, total: number, text: string) {
  return `<div><p class="metric"><b>${value}</b> <span>/ ${total}</span></p><p class="muted">${text}</p></div>`
}

function executed(cases: CaseNode[]) {
  const done = cases.filter(({ executions }) => executions.length).length
  return metric(done, cases.length, 'Casos vinculados com registro de execução')
}

function trialsMetric({ efficacy: { trials } }: ApiMap) {
  if (!trials.length)
    return '<div><p class="metric"><b>–</b></p><p class="muted">Nenhum ensaio informado</p></div>'
  const found = trials.filter(({ state }) => state === 'demonstrated').length
  return metric(found, trials.length, 'Ensaios com defeito detectado')
}

function runPanel(map: ApiMap) {
  const { evidence } = map.delivery
  const cases = casesOf(map)
  const results = outcomes(cases)
  const state = evidence
    ? `<span class="fresh${evidence.freshness === 'current' ? ' current' : ''}">${esc(evidence.freshness === 'current' ? 'Mesma entrega' : label('freshness', evidence.freshness))}</span>`
    : ''
  const body = evidence
    ? `<div class="metrics">${executed(cases)}${trialsMetric(map)}</div>` +
      `<p class="run-line">${icon('clock')}<span class="muted">Tentativas desses casos</span> ` +
      `<strong>${esc(results.join(' · ') || 'nenhuma registrada')}</strong></p>`
    : '<p class="empty">Nenhuma execução atual informada. Nada conta como comprovado.</p>' +
      `<div class="metrics single">${trialsMetric(map)}</div>`
  return (
    `<article class="panel run"><div class="panel-head"><h2>Execução avaliada</h2>${state}</div>` +
    `${body}${technical(map)}</article>`
  )
}

/** Official rows are counted as received, only for the operations of this map. */
function officialCard({ operations }: ApiMap): Card {
  const rows = operations.flatMap(({ official }) => official)
  const unique = [
    ...new Map(rows.map((row) => [`${row.criterion}\n${row.revision}`, row])).values(),
  ]
  const covered = unique.filter((row) => row.covered).length
  return unique.length
    ? [
        'Cobertura oficial',
        `${covered} de ${unique.length}`,
        'critérios ligados a estas operações, segundo o mapa de produto',
        '',
      ]
    : ['Cobertura oficial', '–', 'não informada para estas operações', '']
}

type Card = [name: string, value: number | string, text: string, tone: string]

/** Tone of a card that only matters when its number is not zero. */
const alarm = (total: number, tone: string) => (total ? tone : '')

function counts(map: ApiMap) {
  const { summary } = map
  const { proofs } = summary
  const open = proofs.missing + proofs['not-executed']
  const cards: Card[] = [
    ['Com falha', proofs.failed, 'requisitos', alarm(proofs.failed, 'bad')],
    ['Em dúvida', proofs.doubtful, 'requisitos', alarm(proofs.doubtful, 'doubt')],
    ['Sem prova', open, `requisitos, ${proofs['not-executed']} não executados`, alarm(open, 'gap')],
    ['Operações', summary.operations, `${summary.operationsWithoutRule} sem regra ligada`, ''],
    ['Regras', summary.rules, `${summary.rulesWithoutOperation} sem operação`, ''],
    [
      'Lacunas de família',
      summary.familyGaps,
      'tipos de teste exigidos e sem prova',
      alarm(summary.familyGaps, 'gap'),
    ],
    officialCard(map),
  ]
  const items = cards.map(
    ([name, value, text, tone]) =>
      `<li${tone ? ` class="${tone}"` : ''}><span class="name">${esc(name)}</span> <b>${esc(value)}</b> <small>${esc(text)}</small></li>`,
  )
  return `<ul class="counts" aria-label="Contagens">${items.join('')}</ul>`
}

/** First screen: what is proven, what ran, where the gaps are and what to review first. */
export function renderOverview(map: ApiMap) {
  return (
    '<section id="visao-geral" aria-label="Visão geral"><div class="overview">' +
    `${highlight(map)}${runPanel(map)}${renderModules(map)}${renderFeatured(map)}</div>${counts(map)}</section>`
  )
}
