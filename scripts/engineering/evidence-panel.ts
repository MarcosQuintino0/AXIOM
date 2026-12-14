import { escapeHtml as escape } from '../../src/modules/dashboard/html.js'
import type { DependencyMap, FileSummary } from './map.js'
import type { Coupling, Priority } from './priority.js'

const importance = { low: 'Baixa', medium: 'Média', high: 'Alta' }
const effort = { small: 'Pequeno', medium: 'Médio', large: 'Grande' }

function signed(value: number) {
  return value > 0 ? '+' + value : String(value)
}

/** Count growth in either direction, never hiding new consumers behind fewer imports. */
export function growth(delta: Coupling | null | undefined) {
  return delta ? Math.max(delta.imports, delta.consumers) : null
}

function deltaPanel(delta: Coupling | null) {
  if (!delta) return '<p>Sem base de comparação para o acoplamento.</p>'
  const className = (growth(delta) ?? 0) > 0 ? 'warn' : ''
  const added = delta.added.map((path) => '<li>+ ' + escape(path) + '</li>')
  const removed = delta.removed.map((path) => '<li>− ' + escape(path) + '</li>')
  return (
    '<p class="' +
    className +
    '">Variação de dependências ' +
    signed(delta.imports) +
    ' · consumidores ' +
    signed(delta.consumers) +
    '</p>' +
    (added.length || removed.length ? '<ul>' + added.join('') + removed.join('') + '</ul>' : '')
  )
}

function reviewDetails({ review }: Priority) {
  if (!review) return ''
  const evidence = review.confirmed?.map(
    (item) => '<li>' + escape(item.id) + ' · <code>' + escape(item.source) + '</code></li>',
  )
  return (
    '<p>' +
    escape(review.reason) +
    '</p>' +
    (evidence?.length ? '<ul>' + evidence.join('') + '</ul>' : '')
  )
}

function metric(title: string, value: string | number | null | undefined) {
  return '<div><small>' + title + '</small><b>' + escape(value ?? 'Sem dado') + '</b></div>'
}

/** Show each observed input, any known limitation and the basis of the priority. */
export function priorityPanel(node: FileSummary) {
  if (!node.priority) return ''
  const { points, lines, complexity, review, coverage, missing, reasons, delta } = node.priority
  const fields = [
    metric('Linhas', lines),
    metric('Complexidade', complexity),
    metric('Alterações', node.changes),
    metric('Defeitos confirmados', review?.confirmed?.length),
    metric('Relações', node.runtime + node.consumers.length),
    metric(
      'Linhas cobertas',
      coverage ? coverage.covered + '/' + coverage.total + ' · ' + coverage.percent + '%' : null,
    ),
    metric('Importância', review?.importance ? importance[review.importance] : null),
    metric('Esforço', review?.effort ? effort[review.effort] : null),
  ]
  return (
    '<section class="priority"><h3>Prioridade de revisão · ' +
    points +
    ' pontos</h3>' +
    '<div class="inputs">' +
    fields.join('') +
    '</div>' +
    '<p>' +
    escape(reasons.join(' · ') || 'Nenhum sinal acima dos limites observados.') +
    '</p>' +
    (missing.length
      ? '<p class="warn">Dados ausentes · ' + escape(missing.join(', ')) + '</p>'
      : '') +
    reviewDetails(node.priority) +
    deltaPanel(delta) +
    '</section>'
  )
}

function plural(count: number, one: string, many: string) {
  return Math.abs(count) === 1 ? one : many
}

function policyPanel(data: DependencyMap) {
  if (!data.policy) return ''
  const rows = data.policy.rules.map(
    (rule) =>
      '<li><b>' +
      escape(rule.name) +
      '</b> → ' +
      escape(rule.allows.join(', ') || 'sem destinos') +
      '<p>' +
      escape(rule.reason) +
      ' <code>' +
      escape(rule.decision) +
      '</code></p></li>',
  )
  const changed = data.policy.changes
  return (
    '<details><summary>Política de dependências e decisões</summary>' +
    (changed.length
      ? '<p>Decisões novas ou alteradas · ' + escape(changed.join(', ')) + '</p>'
      : '') +
    '<ul>' +
    rows.join('') +
    '</ul></details>'
  )
}

/** Keep advisories and missing evidence visibly separate from blocking issues. */
export function evidenceOverview(data: DependencyMap, refs: Map<string, string>, edges: number) {
  const warnings = data.warnings?.map((text) => '<li>' + escape(text) + '</li>') ?? []
  const notices =
    data.advisories?.map(
      (item) =>
        '<li><a href="#' +
        refs.get(item.file) +
        '">' +
        escape(item.file) +
        ' · L' +
        item.line +
        '</a> ' +
        escape(item.message) +
        '</li>',
    ) ?? []
  const growing = data.nodes.filter((node) => (growth(node.priority?.delta) ?? 0) > 0)
  const change = edges - (data.previousEdges ?? edges)
  const comparison =
    data.base && data.previousEdges !== null && data.previousEdges !== undefined
      ? 'Base ' +
        escape(data.base.slice(0, 12)) +
        ' · ' +
        signed(change) +
        plural(change, ' relação', ' relações') +
        ' no total · ' +
        growing.length +
        plural(growing.length, ' arquivo', ' arquivos') +
        ' com aumento de dependências ou consumidores.'
      : 'Defina QA_BASE_SHA para medir a variação de acoplamento.'
  return (
    '<p class="comparison">' +
    comparison +
    '</p>' +
    '<p>A prioridade orienta a revisão. Cada sinal vale um ponto, salvo indicação. Menor esforço estimado desempata. Campos ausentes não são zeros medidos.</p>' +
    (warnings.length ? '<ul class="warn">' + warnings.join('') + '</ul>' : '') +
    (notices.length
      ? '<details><summary>' +
        notices.length +
        plural(notices.length, ' alerta', ' alertas') +
        ' para revisão</summary><ul>' +
        notices.join('') +
        '</ul></details>'
      : '') +
    policyPanel(data)
  )
}
