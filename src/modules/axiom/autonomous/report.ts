/* The report is written from the readings. The agent only interprets them, and may be overruled. */
import type { Observation } from '../probes.js'
import { protect } from '../proofs/protect.js'
import type { CaseFile, Gap, InvestigationReport, Judgement, Reading, Verdict } from './model.js'

const titles: Readonly<Record<Verdict, string>> = {
  passed: 'sem divergência no escopo exercitado',
  failed: 'divergência confirmada no escopo exercitado',
  unknown: 'inconclusivo',
}
const results: Readonly<Record<Verdict, string>> = {
  passed: 'confere',
  failed: 'diverge',
  unknown: 'inconclusiva',
}

/** One protected line, so that a text from outside cannot imitate a line of the report. */
const line = (text: string) => protect(text).replace(/\s+/g, ' ').trim()
const quoted = (value: string) => (value ? JSON.stringify(protect(value)) : 'sem valor')
const label = ({ observation }: Reading) => `"${line(observation.name)}"`

/** Result that the values support. A status that contradicts its own values proves nothing. */
export function outcomeOf({ expected, actual, repeat, status }: Observation): Verdict {
  if (!actual || actual !== repeat) return 'unknown'
  return status === (actual === expected ? 'passed' : 'failed') ? status : 'unknown'
}

const relationOf = ({ readings }: Judgement, { id }: Reading) =>
  readings.find((item) => item.id === id)?.relation

/**
 * Gaps still without proof. A critical one declared before the last reading stays open even when the
 * agent drops it: no field links a gap to the reading that would close it, so a person decides.
 */
const openGaps = ({ plan }: CaseFile, judgement: Judgement | undefined): Gap[] =>
  judgement ? [...judgement.gaps, ...plan.gaps.filter((gap) => gap.critical)] : plan.gaps

function readingBlockers({ plan, readings }: CaseFile, judgement: Judgement): string[] {
  // A further reading was requested because it could change the verdict, so it is never optional.
  const optional = new Set(plan.selected.filter((item) => !item.essential).map(({ id }) => id))
  return readings.flatMap((reading) => {
    const relation = relationOf(judgement, reading)
    const main = !optional.has(reading.id) || relation === 'decides'
    if (main && reading.outcome !== 'passed')
      return [`A verificação principal ${label(reading)} não foi confirmada.`]
    return relation === 'related' && reading.outcome === 'failed'
      ? [`A verificação ligada ao pedido ${label(reading)} divergiu.`]
      : []
  })
}

/** Why the readings do not support a pass. The checks declared essential cannot be waived later. */
function passBlockers(file: CaseFile, judgement: Judgement): string[] {
  const decided = file.readings.some(
    (reading) => reading.outcome === 'passed' && relationOf(judgement, reading) === 'decides',
  )
  const gaps = openGaps(file, judgement).filter((gap) => gap.critical)
  return [
    ...readingBlockers(file, judgement),
    ...(decided ? [] : ['Nenhuma leitura confirmada responde diretamente ao pedido.']),
    ...new Set(gaps.map((gap) => `Lacuna crítica: ${line(gap.text)}`)),
  ]
}

function blockersOf(file: CaseFile, judgement: Judgement): string[] {
  if (judgement.verdict === 'unknown') return []
  if (judgement.verdict === 'passed') return passBlockers(file, judgement)
  const proven = file.readings.some(
    (reading) => reading.outcome === 'failed' && relationOf(judgement, reading) === 'decides',
  )
  return proven ? [] : ['Nenhuma divergência repetida responde diretamente ao pedido.']
}

function proofOf(reading: Reading): string {
  const { expected, actual, repeat } = reading.observation
  return `Prova ${label(reading)}: esperado ${quoted(expected)}, observado ${quoted(actual)}, repetição ${quoted(repeat)}. Leitura ${results[reading.outcome]}.`
}

function readingLimits(readings: Reading[], judgement: Judgement | undefined): string[] {
  return readings.flatMap((reading) => {
    if (reading.outcome === 'unknown') return [`Leitura inconclusiva: ${label(reading)}.`]
    if (reading.outcome === 'passed' || !judgement || judgement.verdict === 'failed') return []
    const unrelated = relationOf(judgement, reading) === 'unrelated'
    const note = unrelated ? 'considerada fora do pedido pela IA' : 'sem reprovação do pedido'
    return [`Divergência confirmada em ${label(reading)}, ${note}. Confira.`]
  })
}

function limitsOf(file: CaseFile, judgement: Judgement | undefined) {
  const { input, readings } = file
  const read = new Set(readings.map(({ id }) => id))
  const unread = input.checks.filter((_, id) => !read.has(id))
  return [
    `O parecer cobre só ${readings.length} de ${input.checks.length} verificações autorizadas e não aprova o chamado inteiro.`,
    ...unread.map(({ name }) => `Não verificado: "${line(name)}".`),
    ...readingLimits(readings, judgement),
    ...openGaps(file, judgement).map(({ text }) => `Sem prova: ${line(text)}`),
  ]
}

function rulesOf({ input }: CaseFile, judgement: Judgement): string[] {
  const rules = judgement.basis.flatMap((id) => input.criteria[id] ?? [])
  if (!rules.length) return ['Regra: o valor esperado declarado em cada verificação.']
  return rules.map((rule) => `Regra: ${line(rule)}`)
}

function reportOf(
  file: CaseFile,
  verdict: Verdict,
  lines: string[],
  limits: string[],
): InvestigationReport {
  const { readings } = file
  return {
    selected: readings.map(({ id }) => id),
    observations: readings.map(({ observation }) => observation),
    verdict,
    summary: [`Parecer: ${titles[verdict]}.`, ...readings.map(proofOf), ...lines].join('\n'),
    limitations: [...new Set(limits)],
  }
}

/** Accept the judgement only when the readings support it. Otherwise the report is inconclusive. */
export function concludedReport(file: CaseFile, judgement: Judgement): InvestigationReport {
  const blockers = blockersOf(file, judgement)
  const verdict = blockers.length ? 'unknown' : judgement.verdict
  // The words of a refused judgement would contradict the verdict, so only the reasons remain.
  const analysis = blockers.length
    ? ['O parecer da IA foi recusado porque as leituras não o sustentam.', ...blockers]
    : [`Interpretação da IA: ${line(judgement.explanation)}`]
  const limits = [...limitsOf(file, judgement), ...blockers]
  return reportOf(file, verdict, [...rulesOf(file, judgement), ...analysis], limits)
}

/** Keep the readings of an investigation that ended without a judgement. */
export const unfinishedReport = (file: CaseFile, reason: string): InvestigationReport =>
  reportOf(file, 'unknown', [reason], [...limitsOf(file, undefined), reason])
