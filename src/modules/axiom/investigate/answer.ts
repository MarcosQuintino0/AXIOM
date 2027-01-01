/** What the investigator reads after running tests. */
import type { Ran } from './bench.js'
import type { Difference } from './compare.js'
import { stoppedAlike } from './repeats.js'
import type { TestResult } from './review.js'

/** Letters that the client of the investigator shows of one answer, with some room to spare. */
const longest = 25_000

function shownValue(value: unknown) {
  const text = JSON.stringify(value ?? null)
  return text.length > 400 ? `${text.slice(0, 400)}…` : text
}

/** What was on the screen when the test stopped, so that the next try already knows its names. */
function lastScreen({ steps }: Ran) {
  const body = steps.findLast(({ kind }) => kind === 'tela')?.body
  if (!Array.isArray(body) || !body.length) return []
  const text = body.map((line) => `      ${String(line)}`).join('\n')
  return ['    A tela onde parou:', text.length > 2500 ? `${text.slice(0, 2500)}…` : text]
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
  const lines = failed.map(
    ({ name: check, got, wanted }) =>
      `    ✗ ${check}: obtido ${shownValue(got)}, esperado ${shownValue(wanted)}`,
  )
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

/** What one test showed, as the investigator reads it. */
function resultText({ id, title, before, after, differences: found }: TestResult) {
  const shown = after.steps
    .filter(({ kind }) => kind === 'valor')
    .map(({ label, body }) => `    ${label}: ${shownValue(body)}`)
  return [
    `${id} · ${title}`,
    // The same screen twice would only take room.
    ...(before
      ? [runText('anterior', stoppedAlike(after, before) ? { ...before, steps: [] } : before)]
      : []),
    runText('entregue', after),
    ...slowText(after),
    ...shown,
    comparisonText({ id, before, after, differences: found }),
  ].join('\n')
}

/**
 * The answer of one command. The client cuts a long one without saying what is missing, so here each
 * test keeps its part and `keep` receives the whole text.
 */
export function answerText(
  results: readonly TestResult[],
  keep: (id: string, text: string) => void,
) {
  const texts = results.map((result) => ({ id: result.id, text: resultText(result) }))
  const total = texts.reduce((sum, { text }) => sum + text.length, 0)
  const share = Math.floor(longest / texts.length)
  const fitted = ({ id, text }: { id: string; text: string }) => {
    if (total <= longest || text.length <= share) return text
    keep(id, text)
    const shown = text.slice(0, text.lastIndexOf('\n', share))
    const left = text.slice(shown.length + 1).split('\n').length
    return `${shown}\n  … mais ${left} linhas em saidas/${id}.txt`
  }
  return texts.map(fitted).join('\n\n')
}
