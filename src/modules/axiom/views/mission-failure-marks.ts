/** Words and icons of the investigation of a failed test, shared by its page and the list. */
import type { LucideName, Tone } from '../design/components.js'
import type {
  Cause,
  InvestigationPhase,
  InvestigationStatus,
  InvestigationView,
} from '../failure-lab/model.js'

/** Phase, its name and the block of the page that shows it. */
export const stages: [InvestigationPhase, string, string][] = [
  ['evidence', 'Ler a falha', 'failure'],
  ['hypothesis', 'Levantar hipóteses', 'agents'],
  ['checks', 'Executar verificações', 'checks'],
  ['diagnosis', 'Diagnosticar', 'agents'],
  ['correction', 'Testar a correção', 'correction'],
  ['conclusion', 'Concluir', 'now'],
]
/** Position of the current phase in `stages`. */
export const stageAt = (view: InvestigationView) =>
  stages.findIndex(([phase]) => phase === view.phase)
/** Name of the current stage, for the list of investigations. */
export const failureStage = (view: InvestigationView) => stages[stageAt(view)]?.[1] ?? ''
/** Queued or running: the page changes without the person. */
export const failureOpen = ({ status }: InvestigationView) =>
  status === 'queued' || status === 'running'

export const causeMarks: Record<Cause, [Tone, LucideName]> = {
  automation: ['warn', 'wrench'],
  product: ['fail', 'bug'],
  environment: ['warn', 'server'],
  inconclusive: ['warn', 'circle-help'],
}
type Stopped = Exclude<InvestigationStatus, 'queued' | 'running' | 'done'>
export const stoppedMarks: Record<Stopped, [Tone, LucideName, string]> = {
  failed: ['fail', 'triangle-alert', 'Sem conclusão'],
  cancelled: ['idle', 'circle-stop', 'Cancelada'],
  interrupted: ['warn', 'pause', 'Interrompida'],
}
/** Ended without a conclusion. */
export const isStopped = (status: InvestigationStatus): status is Stopped =>
  Object.hasOwn(stoppedMarks, status)
