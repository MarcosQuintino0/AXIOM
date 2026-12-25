/** The past of the chosen test and what the data suggests about the failure. */
import { code, facts, notice, panel, textLink, timeline } from '../design/components.js'
import { isOpen } from '../details.js'
import { plural, when } from '../format.js'
import {
  type Pipeline,
  runDate,
  runNumber,
  streakAt,
  testTrail,
  type TrailPoint,
} from '../health.js'
import type { TestResult } from '../junit.js'
import type { RunPage } from './run-state.js'
import { runHref } from './tests-parts.js'

const words = { passed: 'Passou', failed: 'Falhou', skipped: 'Ignorado' } as const
const statuses = { passed: 'success', failed: 'failed', skipped: 'skipped' } as const

function bars(points: TrailPoint[], name: string) {
  const recent = points.slice(0, 10).toReversed()
  const [first, last] = [recent[0], recent.at(-1)]
  return timeline({
    bars: recent.map(({ run, status }) => ({
      status: statuses[status],
      href: runHref(run, { test: name }),
      label: `Execução ${runNumber(run)}, ${when(runDate(run))}: ${words[status]}`,
    })),
    first: first ? (when(runDate(first.run)).split(', ')[0] ?? '') : '',
    last: last ? when(runDate(last.run)) : '',
  })
}

function runFact(name: string, run: Pipeline, test: string) {
  const link = textLink({
    href: runHref(run, { test }),
    label: `Execução ${runNumber(run)}, ${when(runDate(run))}`,
  })
  return { name, valueHtml: link }
}

function streakFacts(points: TrailPoint[], at: Pipeline, test: string, unread: number) {
  const { failures, first, lastPassed } = streakAt(points, at)
  if (!first) return ''
  const complete = lastPassed && !unread
  return facts([
    { name: 'Falhas seguidas', value: String(failures) },
    runFact(complete ? 'Primeira falha' : 'Falha mais antiga lida', first, test),
    lastPassed
      ? runFact('Última vez que passou', lastPassed, test)
      : { name: 'Última vez que passou', value: 'Não aparece no que foi lido' },
    { name: 'Commit dos testes', valueHtml: code(first.sha.slice(0, 8)) },
  ])
}

/** This test in the other runs of the same branch whose reports were read. */
export function testHistory(page: RunPage, test: TestResult) {
  const { run, space } = page
  const branch = space.snapshot.pipelines.filter(
    (item) => item.project === run.project && item.ref === run.ref,
  )
  const points = testTrail(branch, (item) => space.details.get(item)?.tests, test)
  const unread = branch.filter(
    (item) => item.id < run.id && !isOpen(item) && !space.details.get(item)?.tests,
  ).length
  const missingText = unread
    ? notice(
        'warn',
        `${plural(unread, 'execução anterior está', 'execuções anteriores estão')} sem relatório lido.`,
      )
    : ''
  return panel(
    'Histórico deste teste',
    `<p>Branch ${code(run.ref)}. Mais antiga à esquerda.</p>` +
      bars(points, test.name) +
      streakFacts(points, run, test.name, unread) +
      missingText,
  )
}

const environment =
  /ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENOTFOUND|net::ERR_|time(?:d )?[ -]?out|connection|conex[ãa]o|tempo (?:limite|esgotado)/i

function testClues(test: TestResult) {
  if (test.status !== 'failed') return []
  const { expected, received, message, detail } = test
  const found: string[] = []
  if (expected && received && expected !== received)
    found.push(
      'O produto respondeu diferente do esperado. Pode ser defeito ou teste desatualizado.',
    )
  if (environment.test(message || detail.split('\n')[0] || ''))
    found.push('A mensagem fala de conexão ou tempo esgotado. Pode ser o ambiente, não o produto.')
  return found
}

/** Which step stopped, when there is no report to explain the failure. */
function stopped(page: RunPage) {
  if (!page.detail || page.detail.tests) return []
  return page.detail.jobs
    .filter((job) => job.status === 'failed')
    .map((job) => {
      const step = job.steps.find((item) => item.status === 'failed')
      const where = step ? ` na etapa “${step.name}”` : ''
      return `O job “${job.name}” parou${where}.`
    })
}

/** What the data suggests. These are hints to check, never a diagnosis. */
export function clues(page: RunPage, test: TestResult | undefined) {
  const found = [...(test ? testClues(test) : []), ...stopped(page)]
  const failed = test ? test.status === 'failed' : page.run.status === 'failed'
  if (!failed && !found.length) return ''
  const body = found.length
    ? found.map((text) => notice('idle', text, { icon: 'ask' })).join('')
    : notice('idle', 'Os dados lidos não dão uma pista. Leia a mensagem e o log.', { icon: 'ask' })
  return panel('Pistas', body)
}
