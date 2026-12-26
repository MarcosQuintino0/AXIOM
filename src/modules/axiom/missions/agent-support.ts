/* Conclusions that the evidence of a real investigation does not support become unknown. */
import { missingFor } from './agent-reference.js'
import type { Attempt } from './store-attempts.js'
import { type CaseRow, casesOf, resultsOf, saveCase } from './store-records.js'
import { ticketSpec } from './views.js'
import { log, type Ports } from './worker-context.js'
import { specsOf } from './worker-run.js'

/** Concluded cases whose own checks contradict the rules, or go beyond them. */
export function unsupportedCases(ports: Ports, attempt: Attempt): CaseRow[] {
  const weak = resultsOf(ports.store, attempt.id).filter((result) => result.evidence.unsupported)
  return casesOf(ports.store, attempt.id).flatMap((row) => {
    const found = weak.find(
      (result) => result.caseId === row.caseId && result.status === row.status,
    )
    if (!found || row.status === 'unknown') return []
    return [{ ...row, status: 'unknown', note: found.evidence.caution ?? '' }]
  })
}

/** Text of an approved rule or acceptance criterion cited by a case. */
function sentenceOf(ports: Ports, attempt: Attempt, basis: string): string {
  const rule = ports.catalog.rules(attempt.ticketNumber).find((entry) => entry.id === basis)
  return rule?.text ?? criteriaOf(ports, attempt).find((entry) => entry.id === basis)?.text ?? ''
}

const criteriaOf = (ports: Ports, attempt: Attempt) =>
  ticketSpec(ports, attempt.ticketNumber).criteria.map((text, index) => ({
    id: `aceite-${index + 1}`,
    text,
  }))

/**
 * Cases that may not support an approval: they cite something that the cases, together, did not
 * show, or the attempt showed no acceptance criterion at all. One case may explore freely, as long
 * as another one shows what both cite. Criteria left out of an approval are told in the history.
 */
export function unverifiedCases(ports: Ports, attempt: Attempt): CaseRow[] {
  const specs = specsOf(ports, attempt)
  const rows = casesOf(ports.store, attempt.id)
  const programs = rows.flatMap((row) => specs.get(row.caseId)?.program ?? [])
  const criteria = criteriaOf(ports, attempt).map(({ id, text }) => ({
    id,
    missing: missingFor(programs, text),
  }))
  const open = criteria.filter(({ missing }) => missing.length > 0)
  const nothingShown = open.length === criteria.length ? open[0] : undefined
  const lowered = rows.flatMap((row) => {
    const id = specs.get(row.caseId)?.rule ?? ''
    const missing = missingFor(programs, sentenceOf(ports, attempt, id))
    const lack = missing.length > 0 ? { id, missing } : nothingShown
    if (!lack) return []
    const note = `Passou, mas nenhum caso verificou o que ${lack.id} pede. Falta: ${lack.missing.join('; ')}. Isso não sustenta aprovação.`
    return [{ ...row, status: 'unknown' as const, note }]
  })
  if (lowered.length === 0)
    for (const { id, missing } of open)
      log(ports, attempt, 'Motor', `${id} ficou sem demonstração. Falta: ${missing.join('; ')}.`)
  return lowered
}

/** Record the cases that lost their conclusion, with the reason. */
export function lowerCases(ports: Ports, attempt: Attempt, rows: CaseRow[]): void {
  for (const row of rows) {
    saveCase(ports.store, attempt.id, row)
    log(ports, attempt, 'Motor', `${row.caseId} ficou sem conclusão. ${row.note}`)
  }
}
