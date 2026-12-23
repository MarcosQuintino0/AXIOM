import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'

import { planImpact } from '../../src/modules/automation/maintenance/impact/index.js'
import { loadMaintenance } from '../../src/modules/automation/maintenance/request.js'
import {
  catalog,
  requirement,
  requirements,
  rule,
  workspace,
} from '../support/maintenance-fixtures.js'

const DATA = 'tests/pedidos/dados.ts'
const DATA_SPEC = 'tests/pedidos/criar.spec.ts'
const OTHER_SPEC = 'tests/pedidos/consultar.spec.ts'
const LOOSE_SPEC = 'tests/envios/enviar.spec.ts'
const CONTRACT = 'docs/apis/pedidos.md'
const OTHER_CONTRACT = 'docs/apis/envios.md'
const CREATED = [1, 2, 3, 4, 5, 6].map((index) => 'PED-0' + index + '-CRIAR')
const READ = 'PED-07-CONSULTAR'
const SENT = 'ENV-01-ENVIAR'
const EVERY = [...CREATED, READ, SENT].sort()
const SECRET = 'valor-reservado'

function specText(ids: string[], imports = '') {
  const cases = ids.map(
    (id) => `  test('Executar o comportamento [${id}]', async () => {
    expect(1).toBe(1)
  })`,
  )
  return `// Escopo: pedidos
// Limite: laboratório local
// Regra: PED-01
import { expect, test } from '@playwright/test'
${imports}

test.describe('Fluxo', () => {
${cases.join('\n\n')}
})
`
}

const source = (path?: string) => ({ title: 'Contrato', revision: '1', ...(path && { path }) })

/** Rule shared by the six created cases and one case of another spec. */
const created = (extra: object = {}) =>
  rule({
    code: 'PED-01',
    domain: 'pedidos',
    name: 'criaPedido',
    source: source(CONTRACT + '#campo'),
    expected: [{ key: 'estado', value: SECRET }],
    cases: [...CREATED.map((id) => ({ id, spec: DATA_SPEC })), { id: READ, spec: OTHER_SPEC }],
    ...extra,
  })

const sent = (extra: object = {}) =>
  rule({
    code: 'ENV-01',
    domain: 'envios',
    name: 'enviaPedido',
    source: source(OTHER_CONTRACT),
    cases: [{ id: SENT, spec: LOOSE_SPEC }],
    ...extra,
  })

const proof = (id: string, extra: object = {}) =>
  requirement({
    id: 'REQ-' + id,
    rule: 'PED-01',
    revision: '1',
    operation: 'criar',
    expected: SECRET,
    case: id,
    ...extra,
  })

const proofs = () => [
  ...CREATED.map((id) => proof(id)),
  proof(READ, { operation: 'consultar' }),
  proof(SENT, { rule: 'ENV-01', operation: 'enviar' }),
]

const links = ['criar', 'consultar', 'enviar'].map((id) => ({
  id,
  endpoint: 'POST /' + id,
  clients: [],
}))

const operation = (id: string, extra: object = {}) => ({
  id,
  method: 'POST',
  risk: 'low',
  traits: [],
  rules: [],
  exceptions: ['Exceção de ' + id],
  uncertainties: ['Dúvida de ' + id],
  ...extra,
})

function suite(t: TestContext) {
  const work = workspace(t)
  const { save } = work
  const setRules = (rules: object[]) =>
    save('suite/docs/regras.json', {
      ...catalog([rule(), ...rules]),
      domains: ['cancelamento', 'pedidos', 'envios'].map((key) => ({ key, title: key })),
    })
  const setProofs = (items: object[], extra: object = {}) =>
    save(
      'suite/docs/requisitos.json',
      requirements([requirement(), ...items], {
        operations: [...requirements().operations, ...links],
        ...extra,
      }),
    )
  const setOperations = (items: object[]) =>
    save('qa/operacoes.json', { schema: 1, operations: items })
  save('suite/' + DATA_SPEC, specText(CREATED, "import { dados } from './dados.js'\nvoid dados"))
  save('suite/' + OTHER_SPEC, specText([READ]))
  save('suite/' + LOOSE_SPEC, specText([SENT]))
  save('suite/' + DATA, 'export const dados = 1\n')
  save('suite/' + CONTRACT, '# Pedidos\n')
  save('suite/' + OTHER_CONTRACT, '# Envios\n')
  setRules([created(), sent()])
  setProofs(proofs())
  const operations = setOperations(['criar', 'consultar', 'enviar'].map((id) => operation(id)))
  const card = async (file: string) => {
    const request = work.request({ changedFiles: [file], operations })
    const report = await planImpact(await loadMaintenance(work.root, request))
    const [item, ...others] = report.queue
    assert.ok(item)
    assert.deepEqual(others, [])
    assert.doesNotMatch(JSON.stringify(report), new RegExp(SECRET, 'u'))
    assert.equal(report.retest.onAcceptance.length, EVERY.length + 1)
    return item
  }
  return { ...work, setRules, setProofs, setOperations, card }
}

const ids = (items: { id: string }[]) => items.map(({ id }) => id).sort()
const codes = (items: { code: string }[]) => items.map(({ code }) => code)

test('explains a changed data file by the rules and proofs of the cases it reaches', async (t) => {
  const item = await suite(t).card(DATA)
  assert.equal(item.certainty, 'confirmed')
  assert.deepEqual(ids(item.cases), CREATED)
  assert.deepEqual(codes(item.rules), ['PED-01'])
  assert.equal(item.rules[0]?.source, CONTRACT)
  assert.deepEqual(item.requirements, CREATED.map((id) => 'REQ-' + id).sort())
  assert.deepEqual(item.exceptions, ['Exceção de criar'])
  assert.deepEqual(item.questions, ['Dúvida de criar'])
  assert.deepEqual(item.context, [CONTRACT, DATA_SPEC, DATA].sort())
})

test('explains a changed spec without following its shared rule to other cases', async (t) => {
  const item = await suite(t).card(OTHER_SPEC)
  assert.deepEqual(ids(item.cases), [READ])
  assert.deepEqual(codes(item.rules), ['PED-01'])
  assert.deepEqual(item.requirements, ['REQ-' + READ])
  assert.deepEqual(item.exceptions, ['Exceção de consultar'])
})

test('links cases through transitions and through the coverage of the risk file', async (t) => {
  const work = suite(t)
  const transition = {
    id: 'TRA-01',
    rule: 'ENV-01',
    revision: '1',
    case: READ,
    target: 'pedido',
    field: 'estado',
    entity: 'pedido',
    sequence: [SECRET, 'outro'],
  }
  work.setProofs([], { transitions: [transition] })
  work.setOperations([
    operation('consultar', { covered: [{ family: 'contract', cases: [READ] }] }),
    operation('enviar'),
  ])
  const item = await work.card(OTHER_SPEC)
  assert.deepEqual(codes(item.rules), ['ENV-01', 'PED-01'])
  assert.deepEqual(item.requirements, ['TRA-01'])
  assert.deepEqual(item.exceptions, ['Exceção de consultar'])
  assert.deepEqual(ids(item.cases), [READ])
})

test('uses the only operation of a rule and asks when there are several', async (t) => {
  const work = suite(t)
  const cites = { rules: [{ code: 'PED-01', revision: '1' }] }
  work.setProofs([])
  work.setOperations([operation('consultar', cites), operation('enviar')])
  assert.deepEqual((await work.card(OTHER_SPEC)).exceptions, ['Exceção de consultar'])
  work.setOperations([operation('consultar', cites), operation('criar', cites)])
  const unclear = await work.card(OTHER_SPEC)
  assert.deepEqual(unclear.exceptions, [])
  assert.equal(unclear.certainty, 'confirmed')
  const question = unclear.questions.find((text) => text.includes(READ)) ?? ''
  assert.match(question, /consultar.*criar/u)
})

test('raises open business questions and unlinked cases without widening', async (t) => {
  const work = suite(t)
  work.setRules([
    created({ pending: 'Qual é o prazo?', gap: 'Falta o caso de limite' }),
    sent({ cases: [], pending: 'Pergunta alheia' }),
  ])
  const item = await work.card(DATA)
  const asked = item.questions.join('\n')
  assert.match(asked, /PED-01.*Qual é o prazo\?/u)
  assert.match(asked, /PED-01.*Falta o caso de limite/u)
  assert.doesNotMatch(asked, /Pergunta alheia/u)
  assert.equal(item.certainty, 'confirmed')
  work.setProofs(CREATED.map((id) => proof(id)))
  const loose = await work.card(LOOSE_SPEC)
  assert.deepEqual([loose.rules, loose.requirements, loose.exceptions], [[], [], []])
  assert.ok(loose.questions.some((text) => text.includes(SENT)))
  assert.equal(loose.certainty, 'confirmed')
})

test('never lets deduced rules narrow the widening of an uncertain helper', async (t) => {
  const work = suite(t)
  work.save('suite/' + LOOSE_SPEC, specText([SENT], "import './nada.js'"))
  const item = await work.card(DATA)
  assert.equal(item.certainty, 'ambiguous')
  assert.equal(item.cases.length, EVERY.length + 1)
  assert.deepEqual(codes(item.rules), ['PED-01'])
  assert.deepEqual(item.context, [CONTRACT, DATA_SPEC, DATA].sort())
})

test('matches a changed contract to rules that cite one of its fragments', async (t) => {
  const item = await suite(t).card(CONTRACT)
  assert.equal(item.certainty, 'confirmed')
  assert.deepEqual(ids(item.cases), [...CREATED, READ].sort())
  assert.deepEqual(codes(item.rules), ['PED-01'])
  assert.equal(item.requirements.length, 7)
  assert.deepEqual(item.exceptions, ['Exceção de consultar', 'Exceção de criar'])
  assert.deepEqual(item.context, [CONTRACT, DATA_SPEC, OTHER_SPEC].sort())
})

test('does not match a contract whose path is only a prefix', async (t) => {
  const work = suite(t)
  work.setRules([created({ source: source(CONTRACT + '.bak#campo') }), sent()])
  const item = await work.card(CONTRACT)
  assert.equal(item.certainty, 'ambiguous')
  assert.deepEqual(item.rules, [])
  assert.equal(item.cases.length, EVERY.length + 1)
})

test('reviews the operations that depend on a changed contract', async (t) => {
  const work = suite(t)
  work.setOperations([operation('criar'), operation('enviar', { dependsOn: ['criar'] })])
  const item = await work.card(CONTRACT)
  assert.equal(item.cases.find(({ id }) => id === SENT)?.reach, 'transitive')
  assert.deepEqual(codes(item.rules), ['PED-01'])
  const data = await work.card(DATA)
  assert.deepEqual(ids(data.cases), CREATED)
})

test('keeps only the changed rule of a case that has several', async (t) => {
  const work = suite(t)
  work.setRules([created(), sent({ cases: [{ id: READ, spec: OTHER_SPEC }] })])
  assert.deepEqual(codes((await work.card(CONTRACT)).rules), ['PED-01'])
  assert.deepEqual(codes((await work.card(OTHER_SPEC)).rules), ['ENV-01', 'PED-01'])
})

test('widens to the domain when a citing rule has no located case', async (t) => {
  const work = suite(t)
  const extra = created({ code: 'PED-02', name: 'semCaso', cases: [], gap: 'Sem caso' })
  work.setRules([created(), extra, sent()])
  const item = await work.card(CONTRACT)
  assert.equal(item.certainty, 'ambiguous')
  assert.ok(item.questions.some((text) => text.includes('PED-02')))
  assert.deepEqual(ids(item.cases), [...CREATED, READ].sort())
})

test('omits a rule source that is not in the suite from the context', async (t) => {
  const work = suite(t)
  work.setRules([created({ source: source('docs/sumiu.md#campo') }), sent()])
  const item = await work.card(DATA)
  assert.deepEqual(item.context, [DATA_SPEC, DATA].sort())
  assert.equal(item.rules[0]?.source, 'docs/sumiu.md')
  const missing = await work.card('docs/sumiu.md')
  assert.equal(missing.certainty, 'ambiguous')
  assert.deepEqual(codes(missing.rules), ['PED-01'])
  assert.deepEqual(ids(missing.cases), [...CREATED, READ].sort())
})
