/** The five stages a person follows, read from the phases that the engine recorded. */
import type { PhaseLink } from '../design/v2-detail.js'
import type { AgentTask } from '../missions/agent-model.js'
import type { AttemptSummary, AttemptView, Phase } from '../missions/model.js'
import { agentName, baseName, isActive } from './mission-shared.js'

const stages: { label: string; phases: Phase[]; target: string }[] = [
  { label: 'Entender', phases: ['ticket', 'sources'], target: 'understood' },
  { label: 'Avaliar impacto', phases: ['impact'], target: 'impact' },
  { label: 'Planejar testes', phases: ['plan'], target: 'plan' },
  { label: 'Executar testes', phases: ['run'], target: 'plan' },
  { label: 'Concluir', phases: ['review', 'verdict'], target: 'agents' },
]
export const stageCount = stages.length

const stageAt = (phase: Phase) => stages.findIndex((stage) => stage.phases.includes(phase))
/** Name of the current stage, for lists. */
export const stageName = ({ phase }: AttemptSummary) => stages[stageAt(phase)]?.label ?? ''

/** Stages of an open attempt. The ones already reached lead to what they produced. */
export function stageLinks(attempt: AttemptSummary): PhaseLink[] {
  const current = stageAt(attempt.phase)
  return stages.map(({ label, target }, index) => {
    const state = index < current ? 'done' : index === current ? 'now' : 'next'
    // While something is being produced, its block may not exist yet.
    const place = index === current && !attempt.counts.total ? 'now' : target
    return { label, target: place, state, note: isActive(attempt) ? 'Agora' : 'Pausa' }
  })
}

/** Recorded work: finished stages, and the share of the scenarios in the current one. */
export function progressOf(attempt: AttemptSummary) {
  const { passed, failed, unknown, total } = attempt.counts
  const position = stageAt(attempt.phase)
  const share = attempt.phase === 'run' && total ? (passed + failed + unknown) / total : 0
  return { position, value: position + share }
}

export const taskNames: Record<AgentTask, string> = {
  analyze: 'Análise e impacto',
  plan: 'Plano de testes',
  assess: 'Leitura dos resultados',
  challenge: 'Cenários da revisão',
  judge: 'Revisão do resultado',
}
const doing: Record<AgentTask, string> = {
  analyze: 'avaliando o impacto',
  plan: 'escrevendo os cenários',
  assess: 'lendo os resultados',
  challenge: 'propondo outros cenários',
  judge: 'revisando o resultado',
}
const phaseWords: Record<Phase, string> = {
  ticket: 'Lendo o chamado e os critérios',
  sources: 'Consultando as mudanças e as regras',
  impact: 'Verificando as áreas afetadas',
  plan: 'Preparando os cenários de teste',
  run: 'Executando o plano de testes',
  review: 'Revisando o resultado',
  verdict: 'Registrando a conclusão',
}

function working(attempt: AttemptView) {
  const calls = (attempt.turns ?? []).filter((turn) => turn.state === 'requested')
  if (calls.length)
    return calls.map(({ role, task }) => `${agentName(role, true)} ${doing[task]}`).join(' · ')
  const running = [...attempt.cases, ...(attempt.reviewCases ?? [])].find(
    (item) => item.status === 'running',
  )
  if (running) return `Testando ${running.spec.id} · ${running.spec.title}`
  return phaseWords[attempt.phase]
}

/** What is happening now, in one sentence built from the records. */
export function nowText(attempt: AttemptView) {
  if (attempt.wish === 'cancel') return 'Cancelando depois da operação atual'
  if (attempt.wish === 'pause') return 'Pausando depois da operação atual'
  if (attempt.status === 'paused') return `Pausada · ${phaseWords[attempt.phase]}`
  if (attempt.status === 'recovering') return 'Conferindo o que já foi feito antes de continuar'
  if (attempt.status !== 'queued') return working(attempt)
  return attempt.waitingFor === 'base'
    ? `Na fila · outra investigação usa o ${baseName(attempt.base)}`
    : 'Na fila · aguardando vaga'
}
