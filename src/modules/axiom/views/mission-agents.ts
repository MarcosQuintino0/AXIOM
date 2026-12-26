/** Who did what in one investigation, with the text of each agent exactly as it arrived. */
import { badge, mark } from '../design/components.js'
import { agentCard, type AgentText, block } from '../design/v2-detail.js'
import { plural } from '../format.js'
import type { AgentAnswer, AgentTurn } from '../missions/agent-model.js'
import type { AttemptView, Role } from '../missions/model.js'
import { usesRealClient } from '../missions/team.js'
import { modeName } from './mission-mode.js'
import {
  agentDetail,
  agentName,
  clientNames,
  isOpen,
  isReal,
  kindNames,
  phaseNames,
} from './mission-shared.js'
import { taskNames } from './mission-stages.js'

const sameRole = (one: Role, other: Role) => one.kind === other.kind && one.number === other.number

/** The written parts of an accepted answer. The impact and the cases have blocks of their own. */
function written(answer: AgentAnswer): string[] {
  switch (answer.task) {
    case 'analyze':
      return [
        answer.analysis,
        ...answer.assignments.map((item) => `Executor ${item.executor}: ${item.focus}`),
      ]
    case 'assess':
      return [
        answer.summary,
        ...answer.readings.map((item) => `${item.caseId}: ${item.explanation}`),
      ]
    case 'judge':
      return [
        answer.opinion,
        ...answer.decisions.map(
          (item) => `${item.caseId} · ${item.agrees ? 'concorda' : 'discorda'}: ${item.reason}`,
        ),
      ]
    default:
      return [answer.summary]
  }
}

/** Seconds and estimated cost. An unknown cost is said, because it is not zero. */
export function spent(ms: number, usd: number | undefined) {
  const cost = usd === undefined ? 'custo desconhecido' : `US$ ${usd.toFixed(2)} estimados`
  return `${Math.round(ms / 1000)} s · ${cost.replace('.', ',')}`
}

function turnText(turn: AgentTurn): AgentText {
  const again = turn.round > 1 ? ` · Chamada ${turn.round}` : ''
  const meta = turn.state === 'requested' ? 'em andamento' : spent(turn.durationMs, turn.costUsd)
  const texts = turn.answer ? written(turn.answer) : []
  return {
    id: `turn-${turn.id}`,
    about: `${taskNames[turn.task]}${again} · ${meta}`,
    problem: turn.failure,
    texts: [...texts, turn.remark].filter(Boolean),
    formatted: true,
    raw: turn.text,
  }
}

const turnMarks: Record<AgentTurn['state'], () => string> = {
  requested: () => mark('run', 'loader-circle', 'Trabalhando'),
  received: () => mark('pass', 'circle-check', 'Respondeu'),
  rejected: () => mark('warn', 'triangle-alert', 'Resposta recusada'),
  failed: () => mark('fail', 'circle-x', 'Não respondeu'),
  interrupted: () => mark('warn', 'pause', 'Interrompido'),
}

/** Name used by the records of the engine, such as `Executor 1`. */
const recordName = ({ kind, number }: Role) =>
  kind === 'executor' ? `${kindNames.executor} ${number}` : kindNames[kind]

/** Scenarios that the laboratory ran for this agent. */
function executions(attempt: AttemptView, role: Role) {
  const cases = [...attempt.cases, ...(attempt.reviewCases ?? [])]
  const own = cases.flatMap((item) =>
    item.results.filter((result) => result.agent === recordName(role)),
  )
  if (!own.length) return []
  const ids = [...new Set(own.map((result) => result.caseId))]
  return [`${plural(own.length, 'execução', 'execuções')} no laboratório: ${ids.join(', ')}`]
}

function realAgent(attempt: AttemptView, role: Role) {
  const turns = (attempt.turns ?? []).filter((turn) => sameRole(turn.role, role))
  const last = turns.at(-1)
  const model = turns.findLast((turn) => turn.model)?.model
  return agentCard({
    name: recordName(role),
    detail: `${clientNames[role.client]} · ${model ?? 'modelo informado na primeira resposta'}`,
    markHtml: last
      ? turnMarks[last.state]()
      : mark('idle', 'minus', isOpen(attempt) ? 'Ainda não começou' : 'Não participou'),
    tasks: executions(attempt, role),
    answers: turns.map(turnText),
  })
}

function simulatedAgent(attempt: AttemptView, role: Role) {
  const advice = attempt.advice.filter((item) => sameRole(item.role, role))
  const numbered = attempt.team.roles.filter((item) => item.kind === role.kind).length > 1
  const last = advice.at(-1)
  return agentCard({
    name: agentName(role, numbered),
    detail: agentDetail(role.client, role.kind),
    markHtml: last ? badge('advice', last.state) : mark('idle', 'minus', 'Ainda não começou'),
    tasks: executions(attempt, role),
    answers: advice.map((item, index) => ({
      id: `advice-${role.kind}-${role.number}-${index}`,
      about: `Sugestão · ${phaseNames[item.phase]}`,
      texts: item.text ? [item.text] : [],
      formatted: true,
    })),
  })
}

/** Suggestions of a real client may cost money, although they never change the script. */
function simulationNote(attempt: AttemptView) {
  const cost = usesRealClient(attempt.team)
    ? ' Cada consulta envia o texto fictício ao provedor e pode consumir cota, com custo desconhecido.'
    : ''
  return `${modeName(attempt)}. As sugestões não mudam o resultado.${cost}`
}

/** The agents of the team, in the order they work. */
export function agentsBlock(attempt: AttemptView) {
  const real = isReal(attempt)
  const note = real
    ? 'O texto original de cada agente está em “Resposta integral”. O laboratório executa os testes e registra o que foi obtido.'
    : simulationNote(attempt)
  const cards = attempt.team.roles.map((role) =>
    real ? realAgent(attempt, role) : simulatedAgent(attempt, role),
  )
  return block(
    { id: 'agents', icon: 'users', title: 'Agentes' },
    `<p class="v2-quiet">${note}</p>`,
    ...cards,
  )
}
