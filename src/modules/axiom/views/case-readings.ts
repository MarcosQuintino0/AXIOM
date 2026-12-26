/*
 * What each check of a case expected and obtained, read from the recorded evidence. Older and newer
 * records have the same sentences, so nothing here depends on when the case ran.
 */
import type { CaseProgram, ProgramCheck } from '../missions/agent-model.js'
import { referenceOf } from '../missions/agent-reference.js'
import type { Evidence, Refund } from '../missions/model.js'
import type { Proof } from '../proofs/model.js'

export interface Reading {
  /** Such as `V-104`. Empty when the record does not separate the checks. */
  sale: string
  label: string
  expected: string
  observed: string
  differs: boolean
  /** The rules do not back this check, so it supports no conclusion. Absent when unknown. */
  weak?: boolean
}
type Compared = Pick<Evidence, 'expected' | 'observed' | 'matches' | 'caution'>

/** One check as the engine writes it. A quoted text of the test may have the same separators. */
const entry = /^(V-\d+), ((?:[^":]|"[^"]*")+): ([\s\S]*)$/
const entriesOf = (text: string) =>
  text.split(/; (?=V-\d+, )/).map((part) => {
    const [, sale = '', label = '', value = ''] = entry.exec(part) ?? []
    return { sale, label, value }
  })

const wholeLabel = 'Resultado'
/** The record does not separate the checks, so both sides are shown as they were written. */
export const isWhole = ({ label }: Reading) => label === wholeLabel

/** ISO dates inside a sentence of the engine, as the person writes them. */
const dates = (text: string) => text.replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, '$3/$2/$1')
const sentence = (text: string) => dates(text.charAt(0).toLocaleUpperCase('pt-BR') + text.slice(1))

/**
 * Whether the rules back this check. The recorded texts cannot tell it for every older execution,
 * so the same reference of the engine reads the program again.
 */
function isWeak({ steps }: CaseProgram, check: ProgramCheck, reading: Reading) {
  const accepts = referenceOf(steps, check, reading.sale)
  if (accepts(check.expected) !== true) return true
  if (!reading.differs || check.check !== 'installments') return false
  // Only installments have more than one right value, so the obtained one may be right too.
  const values = reading.observed.split(', ').map(centsOf)
  return accepts(values.filter((value) => value !== undefined)) === true
}

/** Mark what the rules do not back. Without separate checks, one weak check affects the whole. */
function judged(readings: Reading[], program: CaseProgram, caution: string | undefined) {
  const { steps, checks } = program
  if (readings.some(isWhole)) {
    const isDoubtful =
      caution !== undefined ||
      checks.some((check) => referenceOf(steps, check)(check.expected) !== true)
    return readings.map((reading) => ({ ...reading, weak: isDoubtful }))
  }
  return readings.map((reading, at) => {
    const check = checks[at]
    return { ...reading, weak: !check || isWeak(program, check, reading) }
  })
}

/**
 * Every check of one execution, in the recorded order. `plan` is the program of the case, or only
 * how many checks it has: when the texts do not split into the same quantity, nothing is guessed
 * and both sides stay whole. Only the program tells which checks the rules back.
 */
export function readingsOf(compared: Compared, plan?: number | CaseProgram): Reading[] {
  if (typeof plan !== 'object') return splitReadings(compared, plan)
  return judged(splitReadings(compared, plan.checks.length), plan, compared.caution)
}

function splitReadings({ expected, observed, matches }: Compared, checks?: number): Reading[] {
  const wanted = entriesOf(expected)
  const found = entriesOf(observed)
  const paired = wanted.every(
    ({ sale, label }, at) => sale !== '' && sale === found[at]?.sale && label === found[at]?.label,
  )
  const complete = wanted.length === found.length && wanted.length === (checks ?? wanted.length)
  if (!paired || !complete)
    return [{ sale: '', label: wholeLabel, expected, observed, differs: !matches }]
  return wanted.map(({ sale, label, value }, at) => {
    const read = found[at]?.value ?? ''
    return {
      sale,
      label: sentence(label),
      expected: value,
      observed: read,
      differs: value !== read,
    }
  })
}

/** Such as `Venda nº 104`. An identifier in another format stays as it is. */
export const saleName = (id: string) => id.replace(/^V-(?=\d+$)/, 'Venda nº ')
/** A sentence of the engine with the number of the sale as a person says it. */
export const saleText = (text: string) =>
  text.replace(/\b([Vv]endas?) V-(\d+)/g, '$1 nº $2').replace(/([,:]) V-(\d+)/g, '$1 nº $2')
/** Sales of a subject such as `Vendas V-104, V-105`, in the order they were created. */
export const salesIn = (subject: string) =>
  /^Vendas? /.test(subject) ? (subject.match(/\bV-\d+\b/g) ?? []) : []

/** Values asked back and credited for one sale. */
export interface RefundFacts {
  sale: string
  cents: number | undefined
  refunds: number[]
  credits: number[]
}

const centsOf = (text: string) => {
  const [, sign, whole = '', rest = '00'] = /^(-?)R\$ (\d+)(?:,(\d{2}))?$/.exec(text) ?? []
  return whole === '' ? undefined : (sign ? -1 : 1) * (Number(whole) * 100 + Number(rest))
}

function factsOf(sale: string, movements: number[], refunds: number[], cents?: number) {
  const credits = movements.filter((value) => value < 0).map((value) => -value)
  return { sale, cents: cents ?? movements.find((value) => value > 0), refunds, credits }
}

/** Records of the sale after the last step that wrote something. */
function recordedFacts({ steps }: Pick<Proof, 'steps'>, sale: string): RefundFacts | undefined {
  const states = steps.filter(({ origin }) => origin !== 'read').flatMap(({ after }) => after)
  const last = states.findLast(({ id }) => id === sale)
  if (!last) return undefined
  const values = (items: Pick<Refund, 'cents'>[]) => items.map(({ cents }) => cents)
  return factsOf(sale, values(last.movements), values(last.refunds), last.cents)
}

/** The same values in the sentences kept with the result, when there is no recorded proof. */
function writtenFacts({ timeline }: Evidence, sale: string): RefundFacts | undefined {
  const valuesOf = (source: string, pattern: RegExp) =>
    timeline
      .filter((item) => item.source === source && item.text.startsWith(sale + ': '))
      .flatMap(({ text }) => centsOf(pattern.exec(text)?.[1] ?? '') ?? [])
  const refunds = valuesOf('Gateway local', /aceito, (-?R\$ [\d,]*\d)\.$/)
  const movements = valuesOf('Saldo', /lançamento \S+ de (-?R\$ [\d,]*\d)\.$/)
  return movements.length ? factsOf(sale, movements, refunds) : undefined
}

/** Such as `2 solicitações de R$ 150`. Different values are not guessed, so nothing is read. */
function amountsIn(text: string, noun: string) {
  const pattern = new RegExp(String.raw`^(Um|\d+) ${noun} de (R\$ \d+(?:,\d{2})?)(?=\.|$)`)
  const [, count = '', value = ''] = pattern.exec(text) ?? []
  const cents = centsOf(value)
  return cents === undefined
    ? undefined
    : Array.from({ length: count === 'Um' ? 1 : Number(count) }, () => cents)
}

/** Records of the simulation, whose sentences have no check apart and no value of the sale. */
function simulatedFacts({ timeline, observed }: Evidence, sale: string): RefundFacts | undefined {
  const balance = timeline.find(({ source }) => source === 'Saldo')?.text ?? ''
  const refunds = amountsIn(observed, 'solicitaç(?:ão|ões)')
  const credits = balance.startsWith('Nenhum crédito.') ? [] : amountsIn(balance, 'créditos?')
  return refunds && credits && { sale, cents: undefined, refunds, credits }
}

/** Refunds and credits of one sale, from the proof or from the sentences of the result. */
export const refundFacts = (sale: string, evidence?: Evidence, proof?: Pick<Proof, 'steps'>) =>
  (proof && recordedFacts(proof, sale)) ??
  (evidence && (writtenFacts(evidence, sale) ?? simulatedFacts(evidence, sale)))
