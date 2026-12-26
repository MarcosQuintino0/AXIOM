/*
 * What a failed case showed, in one sentence for the person. Every value comes from the records.
 * Two cases with the same kind of difference are shown together, and are never called one defect.
 */
import { esc } from '../design/components.js'
import { plural } from '../format.js'
import type { CaseSpec, CaseView, Evidence } from '../missions/model.js'
import { money } from '../missions/money.js'
import type { Proof } from '../proofs/model.js'
import {
  type Reading,
  readingsOf,
  type RefundFacts,
  refundFacts,
  salesIn,
} from './case-readings.js'
import { decisive } from './case-shared.js'

/** One execution: its comparison and, when it was recorded, its proof. */
export interface Execution {
  spec: CaseSpec
  evidence: Pick<Evidence, 'subject' | 'expected' | 'observed' | 'matches'> & Partial<Evidence>
  proof?: Pick<Proof, 'steps'> | undefined
}
export interface Finding {
  /** Kind of difference. Equal kinds may still come from different defects. */
  kind: string
  /** Plain sentence, short enough for a heading. */
  title: string
  detailHtml: string
}
export interface FindingGroup {
  finding: Finding
  cases: CaseView[]
}

const strong = (text: string) => `<strong>${esc(text)}</strong>`
const isRefund = ({ label, expected, observed }: Reading) =>
  /estorno/i.test(label) || /solicitaç/i.test(expected + observed)

/** Cancellations of one sale, from the program of the case or from the recorded steps. */
function cancellations({ spec, evidence, proof }: Execution, sale: string) {
  if (spec.program) {
    const steps = spec.program.steps.filter((step) => step.action === 'cancel-sale')
    const names = new Set(steps.map((step) => step.sale))
    return names.size === 1 ? steps.map((step) => step.simultaneous) : []
  }
  // The simulation without a proof only keeps this sentence.
  const isTogether = evidence.timeline?.some(({ text }) =>
    text.startsWith('Dois cancelamentos simultâneos'),
  )
  if (!proof) return isTogether ? [2] : []
  return proof.steps
    .filter((step) => step.kind === 'cancel-sale' && step.origin !== 'read')
    .filter((step) => step.after.some(({ id }) => id === sale))
    .map((step) => step.requests)
}

/** Such as `Quando a venda foi cancelada com 2 pedidos ao mesmo tempo`. Empty when unknown. */
function circumstance(execution: Execution, sale: string) {
  const requests = cancellations(execution, sale)
  const together = Math.max(0, ...requests)
  if (together > 1) return `Com ${strong(`${together} pedidos ao mesmo tempo`)}, `
  return requests.length > 1
    ? `Quando a venda foi cancelada ${strong(`${requests.length} vezes`)}, `
    : ''
}

/** The records must tell the same as the comparison. Otherwise only the comparison is used. */
function agrees({ refunds }: RefundFacts, { label, observed }: Reading) {
  const total = refunds.reduce((sum, cents) => sum + cents, 0)
  if (/valor total/i.test(label)) return observed === money(total)
  return Number.parseInt(observed, 10) === refunds.length || /^Nenhuma/.test(observed)
}

const requests = (count: number) =>
  plural(count, 'solicitação de estorno', 'solicitações de estorno')
/** `de R$ 150` when every value is equal, otherwise each value. */
function valuesOf(cents: number[]) {
  const different = [...new Set(cents)]
  return `de ${(different.length === 1 ? different : cents).map(money).join(' e ')}`
}

function creditText({ credits, refunds }: RefundFacts) {
  if (!credits.length) return ` O saldo da venda ${strong('não registrou crédito')}.`
  const count = plural(credits.length, 'crédito', 'créditos')
  const doubt =
    credits.length === 1 && refunds.length > 1 ? ' Não há prova de crédito em dobro.' : ''
  return ` O saldo da venda registrou ${strong(`${count} ${valuesOf(credits)}`)}.${doubt}`
}

/** How many requests, or which total, the test expected, when the comparison tells it. */
function expectedRequests({ label, expected }: Reading) {
  if (/valor total/i.test(label)) return ` O valor total esperado era ${expected}.`
  const count = Number.parseInt(expected, 10)
  return Number.isNaN(count) ? '' : ` O esperado era ${count || 'nenhuma'}.`
}

function refundFinding(execution: Execution, reading: Reading, facts: RefundFacts): Finding {
  const { cents, refunds } = facts
  const total = refunds.reduce((sum, value) => sum + value, 0)
  const wanted = expectedRequests(reading)
  const when = circumstance(execution, facts.sale)
  const sale = `${when ? 'a' : 'A'} venda${cents === undefined ? '' : ` de ${strong(money(cents))}`}`
  const sum = refunds.length > 1 ? `, que somam ${strong(money(total))}` : ''
  const asked = refunds.length
    ? `gerou ${strong(`${requests(refunds.length)} ${valuesOf(refunds)}`)}${sum}`
    : strong('não gerou solicitação de estorno')
  return {
    kind: 'refund',
    title: refunds.length
      ? `A venda gerou ${requests(refunds.length)}.${wanted}`
      : `A venda não gerou solicitação de estorno.${wanted}`,
    detailHtml: `${when}${sale} ${asked}.${creditText(facts)}`,
  }
}

const headingRoom = 90
function plainFinding(execution: Execution, reading: Reading): Finding {
  const { label, expected, observed } = reading
  const whole = reading.sale === ''
  const title = `${whole ? '' : `${label}: `}${observed}. O esperado era ${expected}.`
  const { id, title: name } = execution.spec
  return {
    // Without separate checks nothing tells that two cases differed in the same point.
    kind: whole ? id : label,
    title: title.length > headingRoom ? `Resultado diferente do esperado em “${name}”` : title,
    detailHtml: `No teste “${esc(name)}”, o esperado era ${strong(expected || 'Não informado')} e o obtido foi ${strong(observed || 'Não informado')}${whole ? '' : ` (${esc(label.toLocaleLowerCase('pt-BR'))})`}.`,
  }
}

/** No difference can be told apart from an expectation that the rules refuse, so none is told. */
const cautiousFinding = ({ id, title }: CaseSpec): Finding => ({
  kind: id,
  title: `Resultado diferente do esperado em “${title}”`,
  detailHtml: `O teste “${esc(title)}” mostrou uma diferença, mas parte do que ele esperava não tem apoio nas regras. Confira a tabela e a ressalva do caso.`,
})

/**
 * The difference that one execution recorded. Undefined when both sides are equal. An expectation
 * that the rules do not back never becomes the sentence, even when it comes first.
 */
export function findingOf(execution: Execution): Finding | undefined {
  const { spec, evidence, proof } = execution
  const all = readingsOf(evidence, spec.program).filter(({ differs }) => differs)
  const different = all.filter(({ weak }) => !weak)
  if (all.length && !different.length) return cautiousFinding(spec)
  for (const reading of different.filter(isRefund)) {
    const sale = reading.sale || salesIn(evidence.subject)[0]
    const facts = sale ? refundFacts(sale, { timeline: [], ...evidence }, proof) : undefined
    if (facts && agrees(facts, reading)) return refundFinding(execution, reading, facts)
  }
  const [first] = different
  return first && plainFinding(execution, first)
}

/** Failed cases by kind of difference. The ones of the plan come before the reviewer's. */
export function findingGroups(
  cases: CaseView[],
  proofOf: (item: CaseView) => Proof | undefined,
): FindingGroup[] {
  const groups = new Map<string, FindingGroup>()
  for (const item of cases.filter(({ status }) => status === 'failed')) {
    const evidence = decisive(item)?.evidence
    const finding = evidence && findingOf({ spec: item.spec, evidence, proof: proofOf(item) })
    if (!finding) continue
    const known = groups.get(finding.kind)
    if (known) known.cases.push(item)
    else groups.set(finding.kind, { finding, cases: [item] })
  }
  return [...groups.values()]
}
