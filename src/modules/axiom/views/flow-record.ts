import { type Check, checks } from '../evidence.js'
import { plural } from '../format.js'
import type { Journal, RecordView } from '../journal.js'

/** Stored states that are verdicts. Every other state is an execution that did not conclude. */
const verdicts = ['failed', 'passed', 'unknown'] as const
export type Verdict = (typeof verdicts)[number]

/** The verdict a stored state stands for, if it is one. */
export const verdictOf = (state: string): Verdict | undefined =>
  verdicts.find((verdict) => verdict === state)

export const unreadable = 'O registro está danificado e não pode ser lido.'

/** A record for lists. A damaged one is left out so that it does not hide the others. */
export function readable(journal: Journal, id: string): RecordView | undefined {
  try {
    return journal.read(id)
  } catch {
    return undefined
  }
}

const executors = new Map([
  ['local', 'Verificações locais'],
  ['claude', 'Claude Code'],
  ['codex', 'Codex'],
])

/** Who ran the attempt, as recorded. */
export const executor = (client: string) => executors.get(client) ?? client

const versionPrefix = 'Versão: '

/** The version written in the first stage, or undefined when the record does not say. */
export function version(run: Pick<RecordView, 'stages'>) {
  const line = run.stages[0]?.lines.find((text) => text.startsWith(versionPrefix))
  const value = line?.slice(versionPrefix.length)
  return value === 'não informado' ? 'não informada' : value
}

/** Position of this attempt among the attempts of its ticket. Records arrive newest first. */
export function attempt(records: { id: string; item: string }[], run: RecordView) {
  const same = records.filter((record) => record.item === run.item)
  const found = same.findIndex((record) => record.id === run.id)
  // The journal returns at most 100 records, so older attempts may be missing from the count.
  return found < 0 || records.length >= 100 ? undefined : same.length - found
}

const count = (list: Check[], status: Check['status']) =>
  list.filter((check) => check.status === status).length

const checked = (total: number) => plural(total, 'verificação', 'verificações')

function failedSentence(list: Check[]) {
  const diverged = count(list, 'failed')
  if (!diverged) return 'O parecer registrado é reprovado. Confira o registro.'
  const verb = diverged === 1 ? 'deu' : 'deram'
  return `${diverged} de ${checked(list.length)} ${verb} um valor diferente do esperado, nas duas leituras.`
}

function unknownSentence(list: Check[]) {
  const open = count(list, 'unknown')
  if (!open) return 'As leituras foram feitas, mas há pendências nos registros.'
  return `${open} de ${checked(list.length)} sem resultado confiável. Não é possível aprovar nem reprovar.`
}

function unreadSentence(run: RecordView, verdict: Verdict) {
  const lines = run.stages[4]?.lines ?? []
  if (verdict === 'unknown' && lines.includes('Nenhuma observação registrada.'))
    return lines.includes('Aguardando versão. Nenhum teste foi disparado.')
      ? 'Nenhum teste rodou, porque a versão não foi informada.'
      : 'Nenhum teste rodou. Não há prova para aprovar nem reprovar.'
  return 'Este registro não permite resumir as verificações. Leia o texto registrado.'
}

/** One sentence about a recorded verdict. The verdict itself is never recalculated. */
export function sentence(run: RecordView, verdict: Verdict) {
  const list = checks(run)
  if (!list) return unreadSentence(run, verdict)
  if (verdict === 'failed') return failedSentence(list)
  if (verdict === 'unknown') return unknownSentence(list)
  const proven = list.every(
    ({ status, expected, actual, repeat }) =>
      status === 'passed' && actual === expected && repeat === expected,
  )
  return proven
    ? `${checked(list.length)}, com o valor esperado nas duas leituras.`
    : 'O parecer registrado é aprovado, mas as verificações não confirmam isso. Confira o registro.'
}

/** What an approval covers. Required next to every approved verdict. */
export function coverage(run: RecordView) {
  const value = version(run)
  const where = value ? 'na versão ' + value : 'na versão informada, que não está no registro'
  return `A aprovação cobre somente as verificações executadas, ${where}.`
}

const listed: readonly (readonly [one: string, many: string])[] = [
  ['critério lido do chamado.', 'critérios lidos do chamado.'],
  ['alteração declarada.', 'alterações declaradas.'],
  ['cobertura declarada.', 'coberturas declaradas.'],
  ['verificação planejada.', 'verificações planejadas.'],
]

/** Short description of a completed stage, only when the record allows counting it. */
export function stageDetail(run: RecordView, position: number) {
  if (position === 4) {
    const list = checks(run)
    return list ? plural(list.length, 'verificação executada.', 'verificações executadas.') : ''
  }
  const words = listed[position]
  const items = run.stages[position]?.lines.filter((line) => line.startsWith('- ')).length
  return words && items ? plural(items, ...words) : ''
}
