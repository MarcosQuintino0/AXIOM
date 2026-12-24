/** The chosen test of a finished run and the list of its tests. */
import { badge, esc, filters, log, notice, panel, table, twoLines } from '../design/components.js'
import type { TestResult } from '../junit.js'
import { missing, pageHref, type RunPage } from './run-state.js'
import { fixed } from './tests-parts.js'

const statusOfTest = { passed: 'success', failed: 'failed', skipped: 'skipped' } as const

/** A test result shown with the same words and icons as a run. */
export const testBadge = (status: TestResult['status']) => badge('pipeline', statusOfTest[status])

function box(name: string, text: string, diverged: boolean) {
  const shown = text || 'Não informado'
  return `<div class="value${diverged ? ' diverged' : ''}"><span class="sr">${esc(`${name}: ${shown}`)}</span><span aria-hidden="true">${name}</span><b aria-hidden="true">${esc(shown)}</b></div>`
}

/** Expected and returned values side by side, when the report tells them. */
function values({ expected, received }: TestResult) {
  if (!expected && !received) return ''
  return `<div class="compare">${box('Esperado', expected, false)}${box('Retornou', received, expected !== received)}</div>`
}

function failureText(test: TestResult) {
  if (test.status !== 'failed')
    return notice(
      test.status === 'passed' ? 'pass' : 'idle',
      test.status === 'passed'
        ? 'Este teste passou nesta execução.'
        : 'Este teste foi ignorado nesta execução.',
    )
  const message = test.message ? `<h3>Mensagem do teste</h3><p>${esc(test.message)}</p>` : ''
  const detail = test.detail ? log('Detalhe da falha', test.detail) : ''
  const none = message || detail ? '' : '<p>O relatório não traz a mensagem da falha.</p>'
  return values(test) + message + detail + none
}

const openTest = (test: TestResult) =>
  panel(test.name, `<p>${esc(test.file)}</p>` + failureText(test), testBadge(test.status))

const views = [
  { id: 'failed', label: 'Falharam' },
  { id: 'passed', label: 'Passaram' },
  { id: 'all', label: 'Todos' },
]
const maxRows = 200

const inView = (tests: TestResult[], id: string) =>
  id === 'all' ? tests : tests.filter((test) => test.status === id)

function testRows(page: RunPage, tests: TestResult[], open: TestResult | undefined) {
  return tests.slice(0, maxRows).map((test) => {
    const current = test === open ? ' aria-current="true"' : ''
    const link = `<a href="${esc(pageHref(page, { test: test.name }))}"${current}>${esc(test.name)}</a>`
    const file = test === open ? `${test.file}, aberto acima` : test.file
    return [twoLines(link, file), testBadge(test.status), fixed(`${test.seconds.toFixed(1)} s`)]
  })
}

function testList(page: RunPage, tests: TestResult[], open: TestResult | undefined) {
  const failed = tests.some((test) => test.status === 'failed')
  const asked = views.find((view) => view.id === page.params.get('show'))?.id
  const shown = asked ?? (failed ? 'failed' : 'all')
  const choices = views.map((view) => ({
    label: view.label,
    count: inView(tests, view.id).length,
    href: pageHref(page, { show: view.id }),
    current: view.id === shown,
  }))
  const list = inView(tests, shown)
  const columns = [{ label: 'Teste' }, { label: 'Resultado' }, { label: 'Tempo', optional: true }]
  const body = list.length
    ? table({ label: 'Testes desta execução', columns, rowsHtml: testRows(page, list, open) })
    : notice('idle', 'Nenhum teste neste filtro.')
  const cut =
    list.length > maxRows
      ? notice('warn', `Mostrando os primeiros ${maxRows} de ${list.length} testes.`)
      : ''
  return panel('Testes desta execução', filters('Testes', choices) + body + cut)
}

/** Why nothing failed may still not mean success. */
function verdict(page: RunPage, tests: TestResult[]) {
  if (!tests.length)
    return notice('warn', 'O relatório não tem nenhum teste. Isso não quer dizer que algo passou.')
  if (tests.some((test) => test.status === 'failed') || page.run.status !== 'failed') return ''
  return notice(
    'warn',
    'A execução falhou, mas o relatório não tem teste com falha. Veja os jobs e o log.',
  )
}

/** A test asked for in the address that the report does not have. */
function notListed(page: RunPage, tests: TestResult[]) {
  const asked = page.params.get('test')
  if (!asked || tests.some((test) => test.name === asked)) return ''
  return notice('warn', `O teste “${asked}” não está no relatório desta execução.`)
}

/** Tests of a finished run, or why they cannot be shown. */
export function report(page: RunPage, open: TestResult | undefined) {
  const tests = page.detail?.tests
  if (!tests) return missing(page, 'testes')
  return (
    notListed(page, tests) +
    verdict(page, tests) +
    (open ? openTest(open) : '') +
    (tests.length ? testList(page, tests, open) : '')
  )
}
