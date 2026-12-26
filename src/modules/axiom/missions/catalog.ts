import { manifest, question, releaseText, rules, suggestion } from './catalog-sources.js'
import { tickets } from './catalog-tickets.js'
import { impactOf } from './impact.js'
import type { Catalog, Commit, Plan, TicketSpec } from './model.js'
import type { CaseDefinition } from './scenarios.js'
import { recordCases } from './scenarios-records.js'
import { refundCases } from './scenarios-refund.js'

const casesOf = (ticket: string): readonly CaseDefinition[] =>
  ticket === '4521' ? refundCases : (recordCases.get(ticket) ?? [])

function firstReason(ticket: TicketSpec): string {
  const ids = rules(ticket.number).map((rule) => rule.id)
  return `Critérios de aceite do chamado e regras ${ids.join(', ')}.`
}

function hazardPlan(base: Plan, added: CaseDefinition[], commit: Commit): Plan {
  const ids = added.map((item) => item.spec.id).join(', ')
  return {
    version: 2,
    reason: `${ids} incluído após a análise do Git. O commit ${commit.sha} pode repetir um pedido que demorou a receber resposta.`,
    cases: [...added.map((item) => ({ ...item.spec })), ...base.cases],
  }
}

function plans(number: string): Plan[] {
  const ticket = tickets.find((item) => item.number === number)
  if (!ticket) return []
  const cases = casesOf(number)
  const first: Plan = {
    version: 1,
    reason: firstReason(ticket),
    cases: cases.filter((item) => !item.hazard).map((item) => ({ ...item.spec })),
  }
  const commit = manifest(ticket.version).commits.find((item) =>
    cases.some((scenario) => scenario.hazard && scenario.hazard === item.hazard),
  )
  if (!commit) return [first]
  const added = cases.filter((item) => item.hazard === commit.hazard)
  return [first, hazardPlan(first, added, commit)]
}

/** Synthetic sources of Mercado Demo. */
export const catalog: Catalog = {
  tickets,
  fixedVersion: '4.18.3',
  manifest,
  rules,
  question,
  impact: (ticket, pinned) => {
    const version = pinned ?? tickets.find((item) => item.number === ticket)?.version ?? ''
    return impactOf(ticket, manifest(version).commits)
  },
  plans,
  scenario: (ticket, caseId) => casesOf(ticket).find((item) => item.spec.id === caseId),
  suggestion,
  releaseText,
}
