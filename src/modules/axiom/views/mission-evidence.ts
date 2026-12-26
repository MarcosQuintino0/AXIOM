/** Evidence tab: what was expected, what was observed and every execution of a scenario. */
import {
  badge,
  code,
  empty,
  esc,
  expectation,
  filters,
  href,
  notice,
  panel,
  table,
} from '../design/components.js'
import type { AttemptView, CaseResult, CaseView, Evidence } from '../missions/model.js'
import { frame } from './mission-frame.js'
import { agentName, clientNames, clock, kindNames, type MissionProps } from './mission-shared.js'

/** The asked scenario, otherwise the one that needs attention first. */
function chosen(attempt: AttemptView, asked: string | null) {
  const found = attempt.cases.find((item) => item.spec.id === asked)
  if (found) return found
  const failed = attempt.cases.find((item) => item.status === 'failed')
  return failed ?? attempt.cases.find((item) => item.results.length)
}

/** The agent of a result, saying when it is simulated. */
export function resultAgent(attempt: AttemptView, result: CaseResult) {
  const number = Number(/\d+$/.exec(result.agent)?.[0] ?? 1)
  const role = attempt.team.roles.find(
    (item) => item.kind === result.role && item.number === number,
  )
  if (!role) return `${kindNames[result.role]} ${clientNames.simulated.toLowerCase()}`
  const numbered = attempt.team.roles.filter((item) => item.kind === role.kind).length > 1
  return agentName(role, numbered)
}

function picker(attempt: AttemptView, current: CaseView) {
  return filters(
    'Cenários',
    attempt.cases.map((item) => ({
      label: item.spec.id,
      href: href('mission', { id: attempt.id, tab: 'evidence', case: item.spec.id }),
      current: item === current,
    })),
  )
}

function timeline({ timeline: items }: Evidence) {
  const columns = [{ label: 'Horário' }, { label: 'Origem' }, { label: 'Registro' }]
  const rowsHtml = items.map((item) => [
    esc(/^\d{4}-/.test(item.time) ? clock(item.time) : item.time),
    esc(item.source),
    esc(item.text),
  ])
  return panel('Sequência observada', table({ label: 'Sequência observada', columns, rowsHtml }))
}

function executions(attempt: AttemptView, results: CaseResult[]) {
  const columns = [
    { label: 'Agente' },
    { label: 'Rodada' },
    { label: 'Resultado' },
    { label: 'Observado', optional: true },
    { label: 'Registro', optional: true },
  ]
  const rowsHtml = results.map((result) => [
    esc(resultAgent(attempt, result)),
    String(result.round),
    badge('case', result.status),
    `${esc(result.evidence.subject)}: ${esc(result.evidence.observed)}`,
    `${code(result.digest.slice(0, 12))} <small>${esc(clock(result.time))}</small>`,
  ])
  return panel('Execuções deste cenário', table({ label: 'Execuções', columns, rowsHtml }))
}

function proof(attempt: AttemptView, current: CaseView) {
  const executed = current.results.filter((item) => item.role === 'executor')
  const result = executed.findLast((item) => !item.evidence.matches) ?? current.results.at(-1)
  if (!result)
    return empty({
      title: 'Sem evidência ainda',
      text: current.note || 'O cenário não foi executado.',
      icon: 'clock',
    })
  const { evidence } = result
  return (
    `<p>${esc(evidence.subject)}</p>` +
    expectation(evidence.expected, evidence.observed, evidence.matches) +
    (evidence.inconclusive
      ? notice('warn', evidence.inconclusive, { lead: 'Sem conclusão.' })
      : '') +
    (evidence.caution
      ? notice('warn', evidence.caution, { lead: 'O que a evidência não prova.' })
      : '') +
    timeline(evidence) +
    executions(attempt, current.results)
  )
}

/** Evidências of one scenario, chosen in the address. */
export function evidenceTab(props: MissionProps, attempt: AttemptView) {
  const current = chosen(attempt, props.params.get('case'))
  if (!current)
    return (
      frame(props, attempt, 'Evidências') +
      empty({ title: 'Nenhuma evidência registrada', icon: 'clock' })
    )
  const waiting =
    current.status === 'analysis'
      ? notice('warn', 'O cenário será repetido com os dados restaurados.', {
          lead: 'A reprodução ainda está em andamento.',
        })
      : ''
  return (
    frame(props, attempt, current.spec.title) +
    picker(attempt, current) +
    `<div class="row"><b>${esc(current.spec.id)}</b>${badge('case', current.status)}<small>Regra ${esc(current.spec.rule)}</small></div>` +
    (current.note ? `<p>${esc(current.note)}</p>` : '') +
    waiting +
    proof(attempt, current)
  )
}
