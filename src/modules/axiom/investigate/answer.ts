/** What the investigator reads after running tests. */
import type { Ran } from './bench.js'
import type { Difference } from './compare.js'
import type { Check } from './kit.js'
import { stoppedAlike } from './repeats.js'
import type { TestResult } from './review.js'

/** Letters that the client of the investigator shows of one answer, with some room to spare. */
const longest = 25_000

function shownValue(value: unknown, most = 400) {
  const text = JSON.stringify(value ?? null)
  return text.length > most ? `${text.slice(0, most)}…` : text
}
/** What the investigator asked to see comes almost whole, because the defect is in the details. */
const longestShown = 4000

/** What was on the screen when the test stopped, so that the next try already knows its names. */
function lastScreen({ steps }: Ran) {
  const body = steps.findLast(({ kind }) => kind === 'tela')?.body
  if (!Array.isArray(body) || !body.length) return []
  const text = body.map((line) => `      ${String(line)}`).join('\n')
  return ['    A tela onde parou:', text.length > 2500 ? `${text.slice(0, 2500)}…` : text]
}

/** The step before a failed check was refused. The refusal may come from a wrong test. */
function refusalText({ steps }: Ran, { after }: Check) {
  const step = steps.findLast(({ n, status }) => n <= after && (status ?? 0) >= 400)
  if (!step) return ''
  return ` (antes, o passo ${step.n} ${step.label} foi recusado com ${step.status})`
}

function runText(name: string, ran: Ran) {
  const failed = ran.checks.filter(({ passed }) => !passed)
  const total = ran.checks.length
  const state = ran.error
    ? `PAROU: ${ran.error}`
    : failed.length
      ? `${failed.length} de ${total} verificações falharam`
      : total
        ? `${total} verificações passaram`
        : 'rodou, sem nenhuma verificação'
  const screen = ran.error ? lastScreen(ran) : []
  const lines = failed.map((check) => {
    const { name: title, got, wanted } = check
    return `    ✗ ${title}: obtido ${shownValue(got)}, esperado ${shownValue(wanted)}${refusalText(ran, check)}`
  })
  return [`  ${name}: ${state}`, ...lines, ...screen].join('\n')
}

const differenceText = (id: string, { step, label, lost, changed }: Difference) =>
  [
    `    ${id}#${step} ${label}`,
    ...lost.map((line) => `      SUMIU: ${line}`),
    ...changed.map((line) => `      mudou: ${line}`),
  ].join('\n')

function comparisonText({ id, before, after, differences: found }: Omit<TestResult, 'title'>) {
  if (!before) return '  Sem versão anterior para comparar.'
  if (found.length)
    return ['  Diferenças entre as versões:', ...found.map((it) => differenceText(id, it))].join(
      '\n',
    )
  if (stoppedAlike(after, before))
    return '  Parou no mesmo lugar nas duas versões, então nada foi comparado. Corrija o teste e rode de novo.'
  if (!after.steps.length) return '  Nenhum passo foi gravado, então nada foi comparado.'
  return before.error || after.error
    ? '  Comparado só até onde o teste parou.'
    : '  As duas versões responderam igual em todos os passos.'
}

/** A volume test that is being corrected takes the same minutes each time, and the investigator has no clock. */
function slowText({ started, ended }: Ran) {
  const seconds = Math.round((ended - started) / 1000)
  if (seconds < 30) return []
  return [
    `  Cada corrida levou ${seconds} s. Se for mudar este teste, acerte-o primeiro com poucos dados e deixe o tamanho que prova o caso para a última corrida.`,
  ]
}

/** A failure that left the test is told at once, while the investigator still knows why. */
function goneText(id: string, gone: readonly Check[]) {
  if (!gone.length) return []
  return [
    `  Isto falhou antes na entregue, e agora saiu do teste ou espera outro valor. Se o produto está errado, é defeito. Se o teste estava errado, diga por quê em "explicacoes", na chave "sumiu ${id}":`,
    ...gone.map(
      ({ name, got, wanted }) =>
        `    ${name}: obtido ${shownValue(got)}, esperado ${shownValue(wanted)}`,
    ),
  ]
}

/** What one test showed, as the investigator reads it. */
export function resultText(
  { id, title, before, after, differences: found }: TestResult,
  gone: readonly Check[] = [],
) {
  const shown = after.steps
    .filter(({ kind }) => kind === 'valor')
    .map(({ label, body }) => `    ${label}: ${shownValue(body, longestShown)}`)
  return [
    `${id} · ${title}`,
    // The same screen twice would only take room.
    ...(before
      ? [runText('anterior', stoppedAlike(after, before) ? { ...before, steps: [] } : before)]
      : []),
    runText('entregue', after),
    ...slowText(after),
    ...goneText(id, gone),
    ...shown,
    comparisonText({ id, before, after, differences: found }),
  ].join('\n')
}

/** Receives the whole text of a test that did not fit. */
export type Keep = (id: string, text: string) => void

/**
 * Many tests in one answer. The client cuts a long one without saying what is missing, so here each
 * test keeps its part and `keep` receives the whole text.
 */
export function fitTexts(
  texts: readonly { id: string; text: string }[],
  keep: Keep,
  room: number = longest,
) {
  const total = texts.reduce((sum, { text }) => sum + text.length, 0)
  const share = Math.floor(room / texts.length)
  const fitted = ({ id, text }: { id: string; text: string }) => {
    if (total <= room || text.length <= share) return text
    keep(id, text)
    const shown = text.slice(0, text.lastIndexOf('\n', share))
    const left = text.slice(shown.length + 1).split('\n').length
    return `${shown}\n  … mais ${left} linhas em saidas/${id}.txt`
  }
  return texts.map(fitted).join('\n\n')
}

/** The answer of one command. */
export const answerText = (
  results: readonly TestResult[],
  keep: Keep,
  goneOf: (result: TestResult) => readonly Check[] = () => [],
) =>
  fitTexts(
    results.map((it) => ({ id: it.id, text: resultText(it, goneOf(it)) })),
    keep,
  )
