import { type Check, checks } from '../evidence.js'
import { plural } from '../format.js'
import { gapPrefix, type Journal, matchedState, type RecordView } from '../journal.js'

/** Stored states that are verdicts. Every other state is an execution that did not conclude. */
const verdicts = ['failed', 'passed', 'unknown'] as const
export type Verdict = (typeof verdicts)[number]

/** The verdict a stored state stands for, if it is one. */
export const verdictOf = (state: string): Verdict | undefined =>
  state === matchedState ? 'passed' : verdicts.find((verdict) => verdict === state)

/** Status that names the result. Passing checks of a real ticket are never called an approval. */
export const resultState = ({ state }: Pick<RecordView, 'state'>, verdict: Verdict) =>
  state === matchedState ? matchedState : verdict

/** What the record says that its checks do not answer. Only a real ticket has these lines. */
export const gapsIn = (run: Pick<RecordView, 'stages'>) =>
  (run.stages[7]?.lines ?? [])
    .filter((text) => text.startsWith(gapPrefix))
    .map((text) => text.slice(gapPrefix.length))

export const unreadable = 'O registro está danificado e não pode ser lido.'

/** A record for lists. A damaged one is left out so that it does not hide the others. */
export function readable(journal: Journal, id: string): RecordView | undefined {
  try {
    return journal.read(id)
  } catch {
    return undefined
  }
}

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

/** Expected value that the suite writes for a test that has to pass. */
export const passingTest = 'Teste aprovado'

/** Whether the checks are automated tests run twice, instead of two readings of a value. */
export const automated = (list: Check[]) =>
  list.every(
    ({ expected, steps }) =>
      expected === passingTest || steps.some((step) => /^\dª rodada: /.test(step)),
  )

function words(list: Check[]) {
  return automated(list)
    ? { one: 'teste', many: 'testes', twice: 'nas duas rodadas' }
    : { one: 'verificação', many: 'verificações', twice: 'nas duas leituras' }
}

const checked = (list: Check[]) => {
  const { one, many } = words(list)
  return plural(list.length, one, many)
}

function failedSentence(list: Check[]) {
  const diverged = count(list, 'failed')
  if (!diverged) return 'O parecer registrado é reprovado. Confira o registro.'
  const verb = diverged === 1 ? 'deu' : 'deram'
  return `${diverged} de ${checked(list)} ${verb} um valor diferente do esperado, ${words(list).twice}.`
}

function unknownSentence(list: Check[]) {
  const open = count(list, 'unknown')
  if (!open) return 'As leituras foram feitas, mas há pendências nos registros.'
  return `${open} de ${checked(list)} sem resultado confiável. Não é possível aprovar nem reprovar.`
}

function unreadSentence(run: RecordView, verdict: Verdict) {
  const lines = run.stages[4]?.lines ?? []
  if (verdict === 'unknown' && lines.includes('Nenhuma observação registrada.'))
    return lines.includes('Aguardando versão. Nenhum teste foi disparado.')
      ? 'Nenhum teste rodou, porque a versão não foi informada.'
      : 'Nenhum teste rodou. Não há prova para aprovar nem reprovar.'
  return 'Este registro não permite resumir as verificações. Leia o texto registrado.'
}

function passedSentence(list: Check[]) {
  const proven = list.every(
    ({ status, expected, actual, repeat }) =>
      status === 'passed' && actual === expected && repeat === expected,
  )
  if (!proven)
    return 'O parecer registrado é aprovado, mas as verificações não confirmam isso. Confira o registro.'
  if (!automated(list)) return `${checked(list)}, com o valor esperado nas duas leituras.`
  return `${checked(list)} ${list.length === 1 ? 'passou' : 'passaram'} nas duas rodadas.`
}

/** One sentence about a recorded verdict. The verdict itself is never recalculated. */
export function sentence(run: RecordView, verdict: Verdict) {
  const list = checks(run)
  if (!list) return unreadSentence(run, verdict)
  if (verdict === 'failed') return failedSentence(list)
  return verdict === 'unknown' ? unknownSentence(list) : passedSentence(list)
}

/** Result of the deterministic review of the records. */
export function consistency(run: RecordView) {
  const lines = run.stages[6]?.lines ?? []
  if (lines[0] !== 'Conferência determinística de consistência dos registros:')
    return 'Ver registro'
  if (lines[1] === 'Nenhuma inconsistência encontrada.') return 'Sem falhas'
  return plural(lines.length - 1, 'pendência', 'pendências')
}

/** What the recorded verdict is worth and what it leaves out. A check without reading did not run. */
export function scope(run: RecordView) {
  const value = version(run)
  const named = value && value !== 'não informada'
  const list = checks(run) ?? []
  const read = list.filter(({ actual }) => actual !== 'não informado')
  const { one, many } = words(list)
  const [done, dones] = automated(list) ? ['executado', 'executados'] : ['executada', 'executadas']
  const what = read.length
    ? plural(read.length, `${one} ${done}`, `${many} ${dones}`)
    : 'o que está no registro'
  const where = named ? `a versão ${value} e para ${what}` : `${what}, sem versão informada`
  return `Vale para ${where}. Não comprova os demais comportamentos do produto.`
}

/** What an approval covers. Required next to every approved verdict. */
export function coverage(run: RecordView) {
  const value = version(run)
  const where = value ? 'na versão ' + value : 'na versão informada, que não está no registro'
  if (run.state === matchedState)
    return `Isso vale só para as verificações executadas, ${where}, e não aprova o chamado.`
  return `A aprovação cobre somente as verificações executadas, ${where}.`
}

const listed: readonly (readonly [one: string, many: string])[] = [
  ['critério declarado.', 'critérios declarados.'],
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
