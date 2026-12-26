/** What waits for the person, read from the attempts and their reports. */
import { href } from '../design/components.js'
import type { FailureLab } from '../failure-lab/lab.js'
import type { InvestigationView } from '../failure-lab/model.js'
import type { AttemptSummary, MissionReads, Publication } from '../missions/model.js'
import { reusableRetest } from '../missions/retest.js'
import { isOpen } from './mission-shared.js'

export interface Need {
  attempt: AttemptSummary
  title: string
  action: string
  href: string
}

const need = (attempt: AttemptSummary, title: string, action: string, view: string): Need => ({
  attempt,
  title,
  action,
  href: href(view, { id: attempt.id }),
})

/** A draft asks for attention until the person marks the result as read. */
function reportNeed(attempt: AttemptSummary, report: Publication) {
  if (report.state === 'uncertain')
    return need(attempt, 'Envio sem confirmação', 'Conferir envio', 'mission-report')
  if (report.state !== 'draft' || attempt.readAt) return undefined
  return need(attempt, 'Relato para revisar', 'Revisar relato', 'mission-report')
}

/** A confirmed report of a failure whose base already runs another version. */
function retestNeed(desk: MissionReads, attempt: AttemptSummary, all: AttemptSummary[]) {
  const report = desk.publication(attempt.id, 'report')
  if (report?.state !== 'confirmed' || attempt.outcome !== 'failed') return undefined
  const installed = desk.installation(attempt.base)
  const { fixedVersion } = desk.catalog
  if (installed.version !== fixedVersion || attempt.version === fixedVersion) return undefined
  if (all.some((other) => reusableRetest(other, attempt.id, installed))) return undefined
  return need(attempt, 'Reteste disponível', 'Retestar correção', 'mission-report')
}

function needsOf(desk: MissionReads, attempt: AttemptSummary, all: AttemptSummary[]) {
  if (attempt.questionOpen && isOpen(attempt))
    return [need(attempt, 'Dúvida sobre a regra', 'Responder dúvida', 'mission-question')]
  if (attempt.status === 'paused')
    return [need(attempt, 'Investigação em pausa', 'Abrir investigação', 'mission')]
  if (attempt.status !== 'ended') return []
  // A failed retest prepares another report. A passed one only has its result to read.
  const report = desk.publication(attempt.id, 'report')
  const found = report && reportNeed(attempt, report)
  const retest = retestNeed(desk, attempt, all)
  const asked = [found, retest].filter((item) => item !== undefined)
  if (asked.length || attempt.readAt) return asked
  return [need(attempt, 'Resultado para revisar', 'Ver resultado', 'mission')]
}

/** Finished and not read yet. A cancelled one was already a decision of the person. */
export const failureWaits = ({ status, readAt }: InvestigationView) =>
  !readAt && (status === 'done' || status === 'failed' || status === 'interrupted')

/** Investigations of automated tests that wait for the person. */
export const failuresToReview = (failures: Pick<FailureLab, 'investigations'> | undefined) =>
  (failures?.investigations() ?? []).filter(failureWaits)

/** A newer attempt supersedes ordinary prompts but cannot resolve an earlier uncertain send. */
export function needs(desk: MissionReads): Need[] {
  const all = desk.attempts()
  const seen = new Set<string>()
  return all.flatMap((attempt) => {
    const group = attempt.ticket + ' ' + attempt.kind
    if (seen.has(group)) {
      const report = desk.publication(attempt.id, 'report')
      return report?.state === 'uncertain'
        ? [need(attempt, 'Envio sem confirmação', 'Conferir envio', 'mission-report')]
        : []
    }
    seen.add(group)
    return needsOf(desk, attempt, all)
  })
}
