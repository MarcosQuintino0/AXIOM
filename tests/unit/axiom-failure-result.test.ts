import assert from 'node:assert/strict'
import { test } from 'node:test'

import { conclude } from '../../src/modules/axiom/failure-lab/conclude.js'
import type {
  Correction,
  Diagnosis,
  InvestigationView,
  TestRun,
  Truth,
} from '../../src/modules/axiom/failure-lab/model.js'
import { digestOf, suite } from '../../src/modules/axiom/failure-lab/specs.js'
import { missionFailure } from '../../src/modules/axiom/views/mission-failure.js'
import type { MissionProps } from '../../src/modules/axiom/views/mission-shared.js'
import type { Workspace } from '../../src/modules/axiom/workspace.js'
import { present } from '../support/fixtures.js'

const stamp = '2026-12-26T12:00:00.000Z'
const spec = present(suite()[0])
const truth = (observed: string): Truth => ({
  subject: 'Saldo da venda',
  expected: 'R$ 0',
  observed,
  matches: observed === 'R$ 0',
})
const run = (change: Partial<TestRun> = {}): TestRun => ({
  spec: spec.id,
  digest: digestOf(spec),
  screen: 42,
  version: '4.18.2',
  sale: 'V-1',
  status: 'failed',
  kind: 'missing-field',
  expected: 'R$ 0',
  observed: 'Campo ausente',
  steps: [],
  fields: [],
  truth: truth('R$ 0'),
  screenshot: '',
  started: stamp,
  ms: 1,
  ...change,
})
const passed = run({ status: 'passed', kind: '', observed: 'R$ 0' })
const correction: Correction = {
  state: 'validated',
  reason: 'A cópia passou.',
  change: { step: 'conferir', from: 'saldo-venda', to: 'saldo-atual' },
  original: { before: 'x', after: 'x', lines: ['Conferir "saldo-venda"'] },
  copy: { digest: 'y', lines: ['Conferir "saldo-atual"'] },
  runs: [passed, passed],
  control: run({ kind: 'different-value', observed: 'R$ 10' }),
}
const diagnosis: Diagnosis = {
  cause: 'automation',
  explanation: '**Campo** renomeado',
  evidence: [],
  gaps: [],
  change: undefined,
}
const suggestion = {
  title: '## Conferir o **extrato** em `R$`',
  reason: 'r',
  expected: 'e',
  check: 'none' as const,
}

interface Case {
  first?: TestRun
  again?: TestRun
  correction?: Correction
}
/** The conclusion comes from the real engine, so the page never explains an invented one. */
function pageOf({ first = run(), again = run(), correction: fix }: Case, query = '') {
  const failure = {
    id: '2-' + spec.id,
    project: 'mercado-demo/automacao-web',
    pipeline: 2,
    job: 21,
    spec,
    run: first,
    history: [],
  }
  const { expected, observed } = again
  const checks = [
    { check: 'repeat' as const, title: 'Repetir', expected, observed, matches: false, run: again },
  ]
  const view: InvestigationView = {
    id: 'F-1',
    failure,
    status: 'done',
    phase: 'conclusion',
    created: stamp,
    ended: stamp,
    problem: '',
    answers: [],
    hypothesis: { understanding: 'a', hypothesis: 'b', cases: [suggestion] },
    checks,
    diagnosis,
    correction: fix,
    conclusion: conclude({ failure, checks, diagnosis, correction: fix }),
    events: [],
  }
  return render(view, query)
}
function render(view: InvestigationView, query = '') {
  const space = { options: { failures: { investigation: () => view } } } as unknown as Workspace
  const params = new URLSearchParams(query)
  return missionFailure({ space, params, key: 'csrf', id: 'F-1', view: 'failure' } as MissionProps)
}

const resultOf = (html: string) =>
  html.slice(html.indexOf('id="result"'), html.indexOf('id="more"'))
/** Words beside `Produto` and `Teste automatizado`. */
const sidesOf = (html: string) =>
  ['Produto', 'Teste automatizado'].map(
    (name) =>
      new RegExp(`<strong>${name}</strong></div><span[^>]*><svg.*?</svg>([^<]+)`).exec(html)?.[1],
  )

test('a test that got old says which field changed and proves it in a copy', () => {
  const html = resultOf(pageOf({ correction }))
  assert.match(html, /Falha da automação[\s\S]*Por que quebrou[\s\S]*Correção validada na cópia/)
  assert.match(html, /procurava o campo “saldo-venda”\. Na tela 42, o campo certo é “saldo-atual”/)
  assert.deepEqual(sidesOf(html), ['Respeita a regra', 'Precisa de ajuste'])
  assert.match(html, /O teste original não foi alterado\. A cópia passou em 2 de 2 execuções\./)
})

test('a product defect shows the values of the rule and of the product', () => {
  const broken = run({ kind: 'different-value', observed: 'R$ 10', truth: truth('R$ 10') })
  const html = resultOf(pageOf({ first: broken, again: broken }))
  assert.match(html, /deveria ser “R\$ 0”\. O produto registrou “R\$ 10”/)
  assert.deepEqual(sidesOf(html), ['Contraria a regra', 'Apontou o defeito'])
  const hidden = run({ truth: truth('R$ 10') })
  const behind = pageOf({ first: hidden, again: hidden })
  assert.deepEqual(sidesOf(behind), ['Contraria a regra', 'Parou por outro motivo'])
})

test('without enough records nobody is blamed', () => {
  const unread = run({ truth: undefined })
  assert.deepEqual(sidesOf(pageOf({ first: unread, again: unread })), [
    'Não avaliado',
    'Sem conclusão',
  ])
  const changed = pageOf({ first: run({ truth: truth('R$ 10') }), again: run() })
  assert.deepEqual(sidesOf(changed), ['Sem conclusão', 'Sem conclusão'])
  const down = run({ kind: 'environment', truth: undefined })
  const html = pageOf({ first: down, again: down })
  assert.match(html, /não diz nada sobre o produto nem sobre o teste/)
  assert.deepEqual(sidesOf(html), ['Não avaliado', 'Não avaliado'])
})

test('what ran is told apart from what was only suggested, without raw Markdown', () => {
  const html = resultOf(pageOf({ correction }))
  const start = html.indexOf('O que foi executado')
  const middle = html.indexOf('Só sugestão, não executado')
  assert.ok(start > 0 && middle > start)
  const ran = html.slice(start, middle)
  assert.match(ran, /Cópia com a mudança: passou em 2 de 2/)
  assert.match(ran, /Repetir: falhou<[\s\S]*Cópia sem a ação principal: falhou, como deveria</)
  assert.doesNotMatch(ran, /extrato/)
  assert.match(
    html.slice(middle),
    /<li>Aplicar a mudança no teste original<\/li><li>Conferir o extrato em R\$<\/li>/,
  )
  assert.doesNotMatch(html, /\*\*|Como a conclusão foi obtida/)
})

test('the technical records stay closed and complete, with links to where it came from', () => {
  const html = pageOf({ correction }, 'state=waiting&q=saldo')
  assert.match(html, /<details id="more" class="v2-more"><summary>Ver detalhes técnicos/)
  const details = html.slice(html.indexOf('id="more"'))
  for (const id of ['checks', 'failure', 'agents', 'history'])
    assert.ok(details.includes(`id="${id}"`), id)
  assert.match(details, /Registros que sustentam a conclusão[\s\S]*Falha original: esperado/)
  const project = 'project=mercado-demo%2Fautomacao-web'
  assert.ok(html.includes(`href="?view=run&amp;${project}&amp;id=2&amp;job=21"`))
  assert.ok(html.includes(`href="?view=suite&amp;${project}"`))
  const back = 'href="?view=missions&amp;origin=automations&amp;state=waiting&amp;q=saldo"'
  assert.equal(html.split(back).length, 3, 'above the title and at the end')
})
