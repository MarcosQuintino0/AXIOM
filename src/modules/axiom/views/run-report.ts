/** The list of the tests of a finished run and what the report does not prove. */
import { badge, esc, filters, notice, panel, table, twoLines } from '../design/components.js'
import type { TestResult } from '../junit.js'
import { candidates, missing, pageHref, type RunPage, snapshotOf, testChoice } from './run-state.js'
import { fixed } from './tests-parts.js'

const statusOfTest = { passed: 'success', failed: 'failed', skipped: 'skipped' } as const

/** A test result shown with the same words and icons as a run. */
const testBadge = (status: TestResult['status']) => badge('pipeline', statusOfTest[status])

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
    const link = `<a href="${esc(pageHref(page, testChoice(page.run, test)))}"${current}>${esc(test.name)}</a>`
    const file = test === open ? `${test.file}, aberto acima` : test.file
    return [twoLines(link, file), testBadge(test.status), fixed(`${test.seconds.toFixed(1)} s`)]
  })
}

/** Every test of the run, with the failed ones first on screen. */
export function testList(page: RunPage, tests: TestResult[], open: TestResult | undefined) {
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

/** Show reported observations side by side without declaring any of them the chosen attempt. */
function alternatives(matches: TestResult[]) {
  const rowsHtml = matches
    .slice(0, maxRows)
    .map((test) => [
      twoLines(esc(test.name), test.file),
      testBadge(test.status),
      esc(test.artifact ? String(test.artifact) : 'Desconhecido'),
      esc(test.message || test.received || test.detail.slice(0, 300) || 'Sem mensagem'),
    ])
  const label = 'Registros possíveis'
  const count = 'Mostrando ' + rowsHtml.length + ' de ' + matches.length + ' registros.'
  const columns = ['Teste', 'Resultado', 'Artefato', 'Mensagem'].map((label) => ({ label }))
  return (
    notice('warn', 'Inconclusivo. Não é possível identificar uma única tentativa. ' + count) +
    table({ label, columns, rowsHtml })
  )
}

/** A test asked for in the address that the report does not have. */
function notListed(page: RunPage, tests: TestResult[]) {
  const asked = page.params.get('test')
  if (page.params.has('summary') && asked === null)
    return notice(
      'warn',
      'Resultado agregado. Selecione um teste para conferir as evidências disponíveis.',
    )
  const matches = candidates(page)
  if (matches.length === 1 || (asked === null && page.params.has('job'))) return ''
  if (matches.length > 1) return alternatives(matches)
  if (page.params.has('seen') && page.params.get('seen') !== snapshotOf(page.run))
    return notice(
      'warn',
      'Inconclusivo. A execução foi atualizada. Selecione o teste no relatório atual.',
    )
  if (asked === null) return ''
  if (tests.some((test) => test.name === asked))
    return notice('warn', 'Inconclusivo. Este teste não aparece no arquivo selecionado.')
  return notice('warn', `O teste “${asked}” não está no relatório desta execução.`)
}

/** Warnings that change how to read the tests of this run, or why there are none. */
export function reportNotes(page: RunPage) {
  const tests = page.detail?.tests
  return tests ? notListed(page, tests) + verdict(page, tests) : missing(page, 'testes')
}
