import type { MaintenanceFinding } from '../model.js'
import type { ChangeState, MaintenanceItem, ProofChange } from '../reports.js'
import { chip, esc, facts, fold, list, section, tag } from './html.js'
import { label } from './labels.js'
import type { ApiMap } from './model.js'
import { ACTIONABLE, findingGroups } from './render-now.js'
import { renderRounds } from './render-rounds.js'
import { renderRequirement } from './render-rule.js'
import { renderLooseRule } from './render-scope.js'

const QUEUE_TOP = 10

function finding(item: MaintenanceFinding) {
  const at = [item.rule, item.requirement, item.file].filter(Boolean).join(' · ')
  return `${esc(item.message)}${at ? ` <span class="muted">${esc(at)}</span>` : ''}`
}

function findings({ findings: found }: ApiMap) {
  const groups = findingGroups(found).map((group) => {
    const [head] = group
    if (!head) return ''
    return fold(
      `${chip('severity', head.severity, group.length)} ${esc(head.message)}`,
      list(group.map(finding), ''),
    )
  })
  return groups.join('') || '<p class="empty">Nenhum achado.</p>'
}

function queueItem(item: MaintenanceItem) {
  const summary =
    `<b>${esc(item.position)}.</b> <strong>${esc(item.id)}</strong> ${esc(item.changes.join('; '))} ` +
    `<span class="muted">risco ${esc(label('risk', item.risk))}, ${esc(label('certainty', item.certainty))}</span>`
  const rules = item.rules.map(
    (rule) => `${rule.code} rev. ${rule.revision}: ${rule.title} (${rule.source})`,
  )
  const cases = item.cases.map((entry) => `${entry.id} em ${entry.spec}`)
  const joined = (values: string[], empty: string) => esc(values.join(' · ') || empty)
  return fold(
    summary,
    facts([
      ['Abrir primeiro', joined(item.context, 'nada indicado')],
      ['Operação', esc(item.operation ?? 'não informada')],
      ['Perguntas', joined(item.questions, 'nenhuma')],
      ['Regras', joined(rules, 'nenhuma')],
      ['Requisitos', joined(item.requirements, 'nenhum')],
      ['Casos', joined(cases, 'nenhum')],
      ['Arquivos', joined(item.files, 'nenhum')],
      ['Exceções', joined(item.exceptions, 'nenhuma')],
    ]),
  )
}

function changeLine(change: ProofChange) {
  const { approval, carriedBy } = change
  return (
    `<strong>${esc(change.requirement)}</strong>${change.critical ? ' ' + tag('crítica') : ''} ${esc(change.detail)} ` +
    `<span class="muted">${esc(change.rule)}${carriedBy ? ' · agora em ' + esc(carriedBy) : ''}` +
    `${approval ? ' · aprovado por ' + esc(approval.reviewer) + ': ' + esc(approval.reason) : ''}</span>`
  )
}

function comparison({ comparison: found }: ApiMap) {
  if (!found) return '<p class="empty">Nenhuma referência anterior foi informada.</p>'
  const states: ChangeState[] = [...ACTIONABLE, 'approved', 'added', 'preserved']
  const groups = states.flatMap((state) => {
    const items = found.changes.filter((change) => change.state === state)
    const title = `Prova ${label('change', state)} (${items.length})`
    return items.length ? [fold(esc(title), list(items.map(changeLine), ''))] : []
  })
  return (
    '<h3>Mudanças de prova</h3>' +
    (groups.join('') || '<p class="empty">Nenhuma mudança de prova.</p>') +
    fold('Referência usada', `<p>${esc(found.baseline)}</p>`, 'tech')
  )
}

function history({ history: entries }: ApiMap) {
  const items = entries.map((entry) => {
    const runs = entry.entries.map(
      (run) => `${run.evidence} (${run.delivery}): ${label('proof', run.state)}`,
    )
    const alert = entry.alert ? label('alert', entry.alert) : 'sem alerta'
    return `<strong>${esc(entry.protects)}</strong> ${esc(entry.requirement)}: ${esc(alert)}<br><span class="muted">${esc(runs.join(' → '))}</span>`
  })
  return list(items, 'Nenhuma regressão protegida foi declarada.')
}

/** Translate the reason code that ends a pending entry such as `RES-01-A: no-trial`. */
function pendingText(entry: string) {
  const split = entry.lastIndexOf(': ')
  if (split < 0) return label('reason', entry)
  return entry.slice(0, split + 2) + label('reason', entry.slice(split + 2))
}

function efficacy({ efficacy: report }: ApiMap) {
  const groups = [...Map.groupBy(report.rules, ({ state }) => state)].map(([state, rules]) => {
    const items = rules.map(
      (rule) =>
        `<strong>${esc(rule.code)}</strong> ${esc(rule.demonstrated)} de ${esc(rule.requirements)}` +
        (rule.pending.length
          ? ` <span class="muted">pendente: ${esc(rule.pending.map(pendingText).join(', '))}</span>`
          : ''),
    )
    return fold(
      `Regras com eficácia ${esc(label('efficacy', state))} (${rules.length})`,
      list(items, ''),
    )
  })
  const transitions = report.transitions.map(
    (entry) =>
      `<strong>${esc(entry.id)}</strong> ${esc(entry.rule)} · ${esc(entry.case)}: ${esc(label('transition', entry.state))}`,
  )
  return (
    (groups.join('') || '<p class="empty">Nenhum ensaio de eficácia informado.</p>') +
    '<h3>Transições de estado</h3>' +
    list(transitions, 'Nenhuma transição declarada.')
  )
}

function impact({ impact: report, queue }: ApiMap) {
  const { affected, onAcceptance, reason } = report.retest
  const changes = report.changes.map(
    (change) => `${esc(label('origin', change.origin))} ${esc(change.id)}: ${esc(change.detail)}`,
  )
  const rest = queue.slice(QUEUE_TOP).map(queueItem)
  return (
    `<p>${chip('status', report.status)} Escopo ${esc(label('scope', report.scope))}. ${esc(reason)}</p>` +
    (queue.slice(0, QUEUE_TOP).map(queueItem).join('') ||
      '<p class="empty">A fila de manutenção está vazia.</p>') +
    (rest.length ? fold(`Mais itens da fila (${rest.length})`, rest.join('')) : '') +
    '<h3>Reteste e mudanças</h3>' +
    fold(`Retestar já (${affected.length})`, list(affected.map(esc), 'Nada a retestar agora.')) +
    fold(
      `Retestar no aceite (${onAcceptance.length})`,
      list(onAcceptance.map(esc), 'Nada a retestar no aceite.'),
    ) +
    fold(`Mudanças detectadas (${changes.length})`, list(changes, 'Nenhuma mudança detectada.'))
  )
}

function orphans({ semOperacao }: ApiMap) {
  const { rules, requirements } = semOperacao
  if (!rules.length && !requirements.length)
    return '<p class="empty">Toda regra e todo requisito estão ligados a uma operação.</p>'
  return (
    fold(
      `Regras sem operação (${rules.length})`,
      rules.map(renderLooseRule).join('') || '<p class="empty">Nenhuma.</p>',
    ) +
    fold(
      `Requisitos com operação não declarada (${requirements.length})`,
      requirements.map(renderRequirement).join('') || '<p class="empty">Nenhum.</p>',
    )
  )
}

/** Global sections that follow the operations. */
export function renderReports(map: ApiMap) {
  return (
    section('sem-operacao', 'Fora de operação', orphans(map)) +
    section('fila', 'Fila de manutenção', impact(map)) +
    section('comparacao', 'Comparação com a referência', comparison(map)) +
    section('historico', 'Histórico protegido', history(map)) +
    section(
      'eficacia',
      'Eficácia das provas',
      efficacy(map),
      'Mostra se a prova já detectou um defeito conhecido, não só se o teste passou.',
    ) +
    renderRounds(map) +
    section('achados', 'Achados', findings(map)) +
    section('limites', 'Limites deste mapa', list(map.limitations.map(esc), 'Nenhum limite.'))
  )
}
