/** Blocks of the page of one automation: last failures, runs and when it broke. */
import { badge, code, entry, facts, notice, panel, table, textLink } from '../design/components.js'
import { plural, when } from '../format.js'
import {
  type Automation,
  lastResult,
  type Pipeline,
  recentRuns,
  runDate,
  runNumber,
  severalBranches,
  streakAt,
  testTrail,
} from '../health.js'
import type { TestResult } from '../junit.js'
import type { Workspace } from '../workspace.js'
import { testChoice } from './run-state.js'
import { duration, fixed, readsDetails, runHref, runLink, testSummary } from './tests-parts.js'

const text = (content: string) => notice('idle', content, { icon: 'list' })

function failedRow(space: Workspace, item: Automation, run: Pipeline, test: TestResult) {
  const branch = item.runs.filter((other) => other.ref === run.ref)
  const trail = testTrail(branch, (other) => space.details.get(other)?.tests, test)
  const { failures } = streakAt(trail, run)
  const row = failures > 1 ? `. Falhou ${failures} vezes seguidas` : ''
  return entry({
    title: test.name,
    detail: test.file + row,
    href: runHref(run, testChoice(run, test)),
    asideHtml: badge('pipeline', 'failed'),
  })
}

/** Why the failed tests of that run cannot be listed; empty when they can. */
function unlisted(space: Workspace, run: Pipeline) {
  if (!readsDetails(space, run.project))
    return 'A AXIOM ainda não lê os testes de projetos do GitLab.'
  const detail = space.details.get(run)
  if (!detail) return 'Lendo os testes.'
  if (detail.tests) return ''
  const why = detail.gap ? ` Motivo: ${detail.gap}.` : ''
  return `Sem relatório de testes nesta execução.${why} Isso não quer dizer que os testes passaram.`
}

function failedList(space: Workspace, item: Automation, run: Pipeline) {
  const why = unlisted(space, run)
  if (why) return text(why)
  const tests = space.details.get(run)?.tests ?? []
  const failed = tests.filter((test) => test.status === 'failed')
  if (failed.length) return failed.map((test) => failedRow(space, item, run, test)).join('')
  return text(
    run.status === 'failed'
      ? 'A execução falhou, mas o relatório não tem teste com falha. Veja os jobs da execução.'
      : 'O relatório não tem teste com falha.',
  )
}

/** Tests that failed in the newest run that matters: the broken one, or the last with a result. */
export function lastFailures(space: Workspace, item: Automation) {
  const run = item.failures ? item.finished[0] : lastResult(item.runs)
  if (!run) return panel('Testes que falharam', text('Nenhuma execução com resultado foi lida.'))
  return panel(
    `Testes que falharam na execução ${runNumber(run)}`,
    failedList(space, item, run),
    textLink({ href: runHref(run), label: 'Abrir execução', icon: 'arrow' }),
  )
}

/** The newest runs. The calendar of the main page opens the older ones. */
export function runTable(space: Workspace, item: Automation) {
  const several = severalBranches(item)
  const rowsHtml = recentRuns(item.runs).map((run) => [
    runLink(run),
    fixed(when(runDate(run))),
    badge('pipeline', run.status),
    fixed(testSummary(space, run)),
    ...(several ? [code(run.ref)] : []),
    fixed(duration(run)),
  ])
  const columns = [
    { label: 'Execução' },
    { label: 'Quando' },
    { label: 'Resultado' },
    { label: 'Testes', optional: true },
    ...(several ? [{ label: 'Branch', optional: true }] : []),
    { label: 'Duração', optional: true },
  ]
  return panel('Execuções', table({ label: 'Execuções desta automação', columns, rowsHtml }))
}

function side(title: string, run: Pipeline) {
  const link = textLink({ href: runHref(run), label: `Execução ${runNumber(run)}` })
  return `<h3>${title}</h3>${facts([
    { name: 'Execução', valueHtml: link },
    { name: 'Quando', value: when(runDate(run)) },
    { name: 'Commit', valueHtml: code(run.sha.slice(0, 8)) },
    ...(run.title ? [{ name: 'Mensagem', value: run.title }] : []),
  ])}`
}

/** The last passing and the first failing run. Only shown while the automation is failing. */
export function whenBroke(item: Automation) {
  const first = item.finished[item.failures - 1]
  if (!item.failures || !first) return ''
  const passed = item.lastPassed
  const count = plural(item.failures, 'falha seguida', 'falhas seguidas')
  const lead = `<p>${count} na branch ${code(item.branch ?? '')}.</p>`
  const before = passed
    ? side('Passou por último', passed)
    : text('Nenhuma execução anterior que passou foi lida. Não dá para dizer quando quebrou.')
  const same = passed?.sha === first.sha ? text('As duas usaram o mesmo commit dos testes.') : ''
  return panel(
    'Quando quebrou',
    lead +
      before +
      side('Primeira que falhou', first) +
      same +
      notice('warn', 'A coincidência de horário é uma pista, não a causa.', { icon: 'ask' }),
  )
}
