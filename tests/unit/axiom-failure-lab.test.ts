import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'

import {
  InvalidAnswer,
  readDiagnosis,
  readHypothesis,
} from '../../src/modules/axiom/failure-lab/analyst.js'
import { conclude } from '../../src/modules/axiom/failure-lab/conclude.js'
import type {
  CheckResult,
  Correction,
  Diagnosis,
  FailureRecord,
  TestRun,
  Truth,
} from '../../src/modules/axiom/failure-lab/model.js'
import {
  changedCopy,
  digestOf,
  suite,
  withoutTrigger,
} from '../../src/modules/axiom/failure-lab/specs.js'
import { FailureStore } from '../../src/modules/axiom/failure-lab/store.js'

const right: Truth = { subject: 'Saldo', expected: 'R$ 0', observed: 'R$ 0', matches: true }
const wrong: Truth = { ...right, observed: 'R$ 150', matches: false }

function specOf(id: string) {
  const spec = suite().find((item) => item.id === id)
  assert.ok(spec)
  return spec
}
const balance = specOf('saldo-apos-cancelamento')
const fields = ['valor-pago', 'saldo-atual'].map((id) => ({ id, label: id, text: 'R$ 0' }))
const run = (change: Partial<TestRun> = {}): TestRun => ({
  spec: balance.id,
  digest: digestOf(balance),
  screen: 42,
  version: '4.18.2',
  sale: 'V-104',
  status: 'failed',
  kind: 'missing-field',
  expected: 'R$ 0',
  observed: 'O campo "saldo-venda" não existe na tela.',
  steps: [],
  fields,
  truth: right,
  screenshot: '',
  started: '2026-12-25T12:00:00.000Z',
  ms: 1,
  ...change,
})
const failure = (first: TestRun): FailureRecord => ({
  id: '2-' + balance.id,
  project: 'mercado-demo/automacao-web',
  pipeline: 2,
  job: 21,
  spec: balance,
  run: first,
  history: [],
})
const repeated = (again: TestRun): CheckResult => ({
  check: 'repeat',
  title: 'Repetir',
  expected: again.expected,
  observed: again.observed,
  matches: again.status === 'passed',
  run: again,
})
const opinion = (cause: Diagnosis['cause']): Diagnosis => ({
  cause,
  explanation: 'x',
  evidence: [],
  gaps: [],
  change: undefined,
})
const correction = (state: Correction['state']): Correction => ({
  state,
  reason: 'Motivo do motor.',
  change: { step: 'conferir', from: 'saldo-venda', to: 'saldo-atual' },
  original: { before: 'a', after: 'a', lines: [] },
  copy: undefined,
  runs: [],
  control: undefined,
})
const causeOf = (first: TestRun, again: TestRun, tried?: Correction) =>
  conclude({
    failure: failure(first),
    checks: [repeated(again)],
    diagnosis: opinion('automation'),
    correction: tried,
  })

test('a changed copy replaces one field and never reaches the original', () => {
  const change = { step: 'conferir', from: 'saldo-venda', to: 'saldo-atual' }
  const { spec: copy } = changedCopy(balance, change, fields)
  assert.ok(copy)
  assert.deepEqual(copy.steps.at(-1), {
    id: 'conferir',
    action: 'expect',
    field: 'saldo-atual',
    expected: 'R$ 0',
  })
  assert.notEqual(digestOf(copy), digestOf(balance))
  assert.deepEqual(balance, specOf(balance.id))
})

test('changing what suite() returned does not change the original', () => {
  const [spec] = suite()
  assert.ok(spec)
  const before = digestOf(spec)
  spec.title = 'changed'
  spec.steps.length = 0
  assert.equal(digestOf(specOf(spec.id)), before)
})

test('a proposal outside the permitted change is refused with its reason', () => {
  const refusal = (step: string, from: string, to: string) =>
    changedCopy(balance, { step, from, to }, fields).refusal
  assert.match(refusal('abrir', 'saldo-venda', 'saldo-atual'), /não usa um campo/)
  assert.match(refusal('outro', 'saldo-venda', 'saldo-atual'), /não usa um campo/)
  assert.match(refusal('conferir', 'outro', 'saldo-atual'), /não é o do teste/)
  assert.match(refusal('conferir', 'saldo-venda', 'process.exit(1)'), /formato inválido/)
  assert.match(refusal('conferir', 'saldo-venda', 'saldo-venda'), /igual ao atual/)
  assert.match(refusal('conferir', 'saldo-venda', 'inexistente'), /não aparece uma única vez/)
})

test('every test of the suite ends in a comparison and loses only its trigger', () => {
  for (const spec of suite()) {
    assert.equal(spec.steps.at(-1)?.action, 'expect')
    assert.equal(withoutTrigger(spec).steps.length, spec.steps.length - 1)
  }
})

test('a broken rule in both runs is a product defect, whatever the agent says', () => {
  const broken = run({ kind: 'different-value', observed: 'R$ 150', truth: wrong })
  const { cause, agrees } = causeOf(broken, broken, correction('validated'))
  assert.equal(cause, 'product')
  assert.equal(agrees, false)
})

test('only a validated copy proves an automation failure', () => {
  assert.equal(causeOf(run(), run(), correction('validated')).cause, 'automation')
  assert.equal(causeOf(run(), run(), correction('rejected')).cause, 'inconclusive')
  assert.equal(causeOf(run(), run()).cause, 'inconclusive')
})

test('missing or conflicting records never reach a cause', () => {
  const down = run({ kind: 'environment', truth: undefined })
  const passed = run({ status: 'passed', kind: '' })
  assert.equal(causeOf(down, down).cause, 'environment')
  assert.equal(causeOf(down, run()).cause, 'inconclusive')
  assert.equal(causeOf(run(), passed, correction('validated')).cause, 'inconclusive')
  assert.equal(causeOf(run(), run({ truth: undefined })).cause, 'inconclusive')
  assert.equal(causeOf(run(), run({ truth: wrong })).cause, 'inconclusive')
})

test('an answer outside the contract is refused and never repaired', () => {
  const item = { title: 'Repetir', reason: 'Ver', expected: 'Passar', check: 'repeat' }
  const answer = { understanding: 'a', hypothesis: 'b', cases: [item] }
  assert.deepEqual(readHypothesis(answer), answer)
  assert.throws(() => readHypothesis({ ...answer, cases: [] }), InvalidAnswer)
  assert.throws(
    () => readHypothesis({ ...answer, cases: [{ ...item, check: 'rm -rf' }] }),
    /fora da lista/,
  )
  assert.throws(() => readHypothesis('texto'), InvalidAnswer)
  const change = { step: 'conferir', from: 'a', to: 'b' }
  const diagnosis = { cause: 'product', explanation: 'x', evidence: [], gaps: [], change }
  assert.throws(() => readDiagnosis(diagnosis), /não aponta falha da automação/)
  assert.equal(readDiagnosis({ ...diagnosis, change: null }).change, undefined)
})

test('the store refuses a record or a file changed outside of the panel', (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'axiom-failure-store-'))
  const store = new FailureStore(folder)
  t.after(() => {
    store.close()
    rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  })
  const id = store.keep('image/png', Buffer.from('print'))
  assert.equal(store.evidence(id)?.body.toString(), 'print')
  const empty = { version: '', started: '', ended: '', tests: [], browser: '' }
  store.save('pipeline', 1, { id: 1, screen: 42, status: 'success', ...empty })
  assert.equal(store.next('pipeline'), 2)
  const other = new DatabaseSync(join(folder, 'failures.db'))
  other.exec("UPDATE evidence SET body=x'00'")
  other.exec(`UPDATE records SET body=replace(body,'success','failed')`)
  other.close()
  assert.equal(store.evidence(id), undefined)
  assert.throws(() => store.read('pipeline', 1), /alterado fora do painel/)
})
