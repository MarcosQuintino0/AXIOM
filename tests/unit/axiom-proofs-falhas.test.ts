import assert from 'node:assert/strict'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { defectDraft, observedText } from '../../src/modules/axiom/failure-lab/draft.js'
import { openFailureLab } from '../../src/modules/axiom/failure-lab/lab.js'
import type {
  CheckResult,
  InvestigationView,
  SaleData,
  TestRun,
} from '../../src/modules/axiom/failure-lab/model.js'
import { digestOf, suite } from '../../src/modules/axiom/failure-lab/specs.js'
import { FailureStore } from '../../src/modules/axiom/failure-lab/store.js'
import { marketFolder, openMarket } from '../support/axiom-market.js'

const search = suite().find((item) => item.id === 'busca-sem-diferenciar-letras')
assert.ok(search)
const spec = search
const first: SaleData = { cents: 15_000, installments: 1, note: 'Entregar na PORTARIA norte' }
const second: SaleData = { cents: 8990, installments: 1, note: 'Deixar com a Portaria do bloco B' }

const run = (change: Partial<TestRun> = {}): TestRun => ({
  spec: spec.id,
  digest: digestOf(spec),
  screen: 42,
  version: '4.18.2',
  sale: 'V-107',
  data: first,
  status: 'failed',
  kind: 'different-value',
  expected: '1',
  observed: '0',
  steps: [],
  fields: [
    { id: 'texto-busca', label: 'Buscar pela observação', text: 'portaria' },
    { id: 'buscar-pedidos', label: 'Buscar', text: 'Buscar' },
    { id: 'pedidos-encontrados', label: 'Pedidos encontrados', text: '0' },
  ],
  truth: {
    subject: 'Resposta da busca por "portaria", sem a tela',
    expected: '1',
    observed: '0',
    matches: false,
  },
  screenshot: '',
  started: '2026-12-26T12:00:00.000Z',
  ms: 1,
  ...change,
})

const gap = 'O texto **gravado** não aparece em "nenhum" registro.'
const explanation = 'Defeito no produto, com confiança moderada.'
const sameCase = 'Buscar com a mesma caixa'

/** A finished investigation of a product defect whose checks all read the run `again`. */
function investigation(again: TestRun, change: Partial<InvestigationView> = {}): InvestigationView {
  const time = '2026-12-26T12:01:00.000Z'
  const check = (name: CheckResult['check']): CheckResult => ({
    check: name,
    title: 'Título de ' + name,
    expected: '1',
    observed: again.truth || name === 'repeat' ? '0' : 'Registros não consultados',
    matches: false,
    run: again,
  })
  const item = { reason: 'Motivo', expected: 'Ver o texto gravado' }
  return {
    id: 'F-1',
    failure: {
      id: '2-' + spec.id,
      project: 'mercado-demo/automacao-web',
      pipeline: 2,
      job: 21,
      spec,
      run: run(),
      history: [],
    },
    status: 'done',
    phase: 'conclusion',
    created: time,
    ended: time,
    problem: '',
    answers: [
      {
        task: 'diagnosis',
        state: 'received',
        raw: '{}',
        remark: '',
        problem: '',
        model: 'scripted',
        session: 's',
        ms: 1,
        costUsd: undefined,
        started: time,
      },
    ],
    hypothesis: {
      understanding: 'a',
      hypothesis: 'b',
      cases: [
        { ...item, title: 'Ver o texto nos registros', check: 'records' },
        { ...item, title: sameCase, check: 'none' },
        { ...item, title: 'Tela anterior', check: 'previous-screen' },
      ],
    },
    checks: [check('repeat'), check('records')],
    diagnosis: { cause: 'product', explanation, evidence: [], gaps: [gap], change: undefined },
    correction: undefined,
    conclusion: { cause: 'product', text: 'Conclusão.', basis: [], agrees: true },
    events: [],
    ...change,
  }
}

/** The page of the investigation, read from a real record in a temporary folder. */
async function pageOf(t: TestContext, view: InvestigationView) {
  const folder = marketFolder(t)
  const own = join(folder, 'mercado-demo')
  const store = new FailureStore(join(own, 'failure-lab'))
  store.save('investigation', 1, view)
  store.close()
  const failures = openFailureLab({ folder: own, allowAssistant: false })
  const market = await openMarket(folder, { failures })
  try {
    return await market.get('?view=failure&id=F-1')
  } finally {
    await market.close()
  }
}
const lineOf = (html: string, title: string) => {
  const start = html.indexOf(`<strong>${title}</strong>`)
  assert.notEqual(start, -1, title)
  const end = html.indexOf('class="v2-line', start)
  return html.slice(start, end === -1 ? undefined : end)
}

test('the draft names the failure and has what a person needs to repeat it', () => {
  const draft = defectDraft(investigation(run({ data: second })))
  const [title] = draft.split('\n')
  assert.equal(title, 'Pedidos encontrados: esperado 1, obtido 0 (regra BUS-002)')
  assert.match(draft, /versão 4\.18\.2, tela 42/)
  assert.match(
    draft,
    /Venda V-107: R\$ 89,90 em 1 parcela, com a observação "Deixar com a Portaria do bloco B"/,
  )
  assert.match(
    draft,
    /2\. Preencher "Buscar pela observação" com "portaria"\n3\. Clicar em "Buscar"/,
  )
  assert.match(draft, /4\. Conferir se "Pedidos encontrados" mostra "1"/)
  assert.match(draft, /sem a tela: pela regra 1, no produto 0/)
  assert.match(draft, /Falha original, pipeline 2: [^\n]*Entregar na PORTARIA norte/)
  assert.match(draft, /Causa no código: não investigada\./)
  assert.doesNotMatch(draft, /texto-busca|buscar-pedidos|pedidos-encontrados/)
})

test('the draft says what was not kept instead of guessing it', () => {
  const { data: _, ...older } = run({ fields: [], observed: '' })
  const draft = defectDraft(investigation(older))
  assert.match(draft, /^pedidos-encontrados: esperado 1, obtido campo vazio/)
  assert.match(draft, /- Venda V-107\. Os dados dela não foram guardados\./)
  assert.match(draft, /Clicar em "buscar-pedidos"/)
})

test('a defect behind another symptom takes its title from the records', () => {
  const draft = defectDraft(investigation(run({ kind: 'missing-field', observed: 'Sem campo.' })))
  assert.match(draft, /^Resposta da busca por "portaria", sem a tela: esperado 1, obtido 0/)
  assert.match(draft, /Obtido: Sem campo\./)
})

test('only a proved product defect has a draft', () => {
  const conclusion = { cause: 'inconclusive' as const, text: '', basis: [], agrees: false }
  assert.equal(defectDraft(investigation(run(), { conclusion })), '')
  assert.equal(defectDraft(investigation(run(), { checks: [] })), '')
})

test('an empty field is not the same as a value that nobody read', () => {
  assert.equal(observedText({ kind: 'different-value', observed: '' }), 'campo vazio')
  assert.equal(observedText({ kind: 'environment', observed: '' }), 'não informado')
  assert.equal(observedText({ kind: 'different-value', observed: '0' }), '0')
})

test('a case whose check ran is shown as executed, never as verified', async (t) => {
  const html = await pageOf(t, investigation(run()))
  const ran = lineOf(html, 'Ver o texto nos registros')
  assert.match(ran, /tone-idle[\s\S]*Executada/)
  assert.match(ran, /Verificação usada · Título de records/)
  assert.match(lineOf(html, sameCase), /Só sugestão/)
  assert.match(lineOf(html, 'Tela anterior'), /Só sugestão/)
  assert.match(lineOf(html, 'Título de records'), /Diferente/)
  assert.match(html, /2 executadas/)
  assert.doesNotMatch(html, /Verificado/)
})

test('a check without records confirms nothing and is not counted as executed', async (t) => {
  const html = await pageOf(t, investigation(run({ truth: undefined, kind: 'missing-field' })))
  for (const title of ['Título de records', 'Ver o texto nos registros'])
    assert.match(lineOf(html, title), /tone-idle[\s\S]*Não avaliada/)
  assert.match(lineOf(html, 'Título de repeat'), /Diferente/)
  assert.match(html, /1 executada</)
})

test('a run that the environment stopped is not a difference in the product', async (t) => {
  const down = run({ truth: undefined, kind: 'environment', observed: 'O navegador parou.' })
  const conclusion = { cause: 'inconclusive' as const, text: 'x', basis: [], agrees: false }
  const html = await pageOf(t, investigation(down, { conclusion }))
  assert.match(lineOf(html, 'Título de repeat'), /Não avaliada/)
  assert.match(html, /0 executadas/)
})

test('the gaps of the agent stay next to the conclusion and its text is untouched', async (t) => {
  const html = await pageOf(t, investigation(run()))
  const escaped = gap.replaceAll('"', '&quot;')
  const result = html.slice(html.indexOf('id="result"'), html.indexOf('id="agents"'))
  assert.match(result, /1 lacuna apontada pelo Claude/)
  assert.ok(result.includes(`<p class="v2-literal">${escaped}</p>`))
  const agent = html.slice(html.indexOf('id="agents"'))
  assert.ok(agent.includes(`<p class="v2-literal">${explanation}</p>`))
  assert.ok(agent.includes(escaped))
})
