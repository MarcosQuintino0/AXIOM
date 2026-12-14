import { digest } from '../../src/core/shared/hash.js'
import { evaluateBatch, type LabBatch } from '../lab/decision.js'
import { parseLedger } from './history.js'
import type { Measurement } from './types.js'

interface Publication {
  date?: string | undefined
  source?: string | undefined
  round?: string | undefined
}

function trialGroup(batch: LabBatch) {
  const targets = batch.expected
    .map(({ skill, caseId, repetition, critical, capability, kind }) =>
      JSON.stringify([skill, caseId, repetition, critical, capability, kind]),
    )
    .sort()
  return digest(JSON.stringify([batch.stage, batch.sample, batch.protocol, targets]))
}

function protocolLabel(batch: LabBatch) {
  const stage = batch.stage === 'holdout' ? 'Reserva' : 'Desenvolvimento'
  const id = batch.sample.slice(0, 12)
  const reviewer = /^behavior-v1 \/ reviewer (.+)$/.exec(batch.protocol)?.[1]
  if (batch.stage === 'development' && reviewer) return 'Mesa v1 · ' + id + ' · revisor ' + reviewer
  return 'Mesa · ' + stage + ' · ' + id + ' · ' + batch.protocol
}

/** Publish reviewed aggregates only. Assigned tasks cannot measure agent routing or discovery. */
export function labMeasurements(
  root: string,
  batch: LabBatch,
  publication: Publication,
): Measurement[] {
  const { date, source, round } = publication
  if (!date || !source) throw new Error('Lab measurements require --date and --source')
  if (round !== undefined && !/^[1-9][0-9]*$/.test(round)) throw new Error('Invalid round number')
  const assessment = evaluateBatch(batch)
  if (!assessment.complete || batch.expected.some((item) => item.kind !== 'behavior')) {
    throw new Error('A complete directed behavior exercise is required')
  }
  const cohort = trialGroup(batch)
  const protocol = protocolLabel(batch)
  const measurements = assessment.bySkill.map(({ skill, behavior, distinctCases }) => ({
    skill,
    date,
    source,
    version: batch.version,
    metric: 'Resposta de mesa',
    kind: 'behavior',
    protocol,
    cohort,
    model: batch.model,
    passed: behavior.count,
    total: behavior.total,
    ...(round === undefined ? {} : { round: Number(round) }),
    note:
      'Tarefa dirigida com revisão independente. O número de casos distintos foi ' +
      distinctCases +
      '. A amostra mede respostas ao exercício, sem avaliar a seleção da skill.',
  }))
  return parseLedger(root, measurements, new Set(batch.expected.map((item) => item.skill)))
}
