import assert from 'node:assert/strict'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { openFailureLab } from '../../src/modules/axiom/failure-lab/lab.js'
import type { PipelineRecord } from '../../src/modules/axiom/failure-lab/model.js'
import { digestOf, suite } from '../../src/modules/axiom/failure-lab/specs.js'
import { FailureStore } from '../../src/modules/axiom/failure-lab/store.js'
import { sha256 } from '../../src/modules/axiom/missions/store.js'
import { diagnosis, openLab, scripted } from '../support/failure-lab.js'

const project = 'mercado-demo/automacao-web'
const balance = '2-saldo-apos-cancelamento'
const noBrowser = () => Promise.reject(new Error('no browser'))

/** The automation after someone edited the balance test: same identifier, other content. */
function edited() {
  const specs = suite()
  const [spec] = specs
  assert.ok(spec)
  spec.title = 'Saldo depois de cancelar'
  spec.rule.text = 'Regra reescrita depois da execução.'
  const last = spec.steps.at(-1)
  assert.equal(last?.action, 'expect')
  last.expected = 'R$ 1'
  return specs
}

/** Run the suite with the original automation and close, as an earlier session did. */
async function recorded(t: TestContext) {
  const { lab, folder } = openLab(t, { browser: noBrowser })
  lab.execute()
  await lab.idle()
  const view = {
    pipelines: lab.pipelines(),
    detail: await lab.source.detail(project, 2, true),
    log: await lab.source.log(project, 21),
  }
  await lab.close()
  return { folder, view }
}
/** Rewrite the saved runs, as a version of the panel or of the product would have left them. */
function rewrite(folder: string, change: (run: PipelineRecord) => PipelineRecord) {
  const store = new FailureStore(join(folder, 'failure-lab'))
  for (const run of store.list('pipeline')) store.save('pipeline', run.id, change(run))
  store.close()
}
const withoutSuite = ({ suite: _, ...run }: PipelineRecord): PipelineRecord => run

/** Open the same folder again, now with the edited automation. */
function reopen(t: TestContext, folder: string, specs = edited()) {
  const { agent, contexts } = scripted(diagnosis('environment'))
  const options = { folder, allowAssistant: true, browser: noBrowser, agent }
  const lab = openFailureLab({ ...options, suite: specs })
  // Hooks run in order and the folder is removed by an earlier one, so each test closes the lab.
  return { lab, contexts }
}

test('an old run keeps its identity, names and texts after the automation changes', async (t) => {
  const { folder, view } = await recorded(t)
  const { lab } = reopen(t, folder)
  try {
    assert.deepEqual(lab.pipelines(), view.pipelines)
    assert.deepEqual(await lab.source.detail(project, 2, true), view.detail)
    assert.equal(await lab.source.log(project, 21), view.log)
    lab.execute()
    await lab.idle()
    const [newest, ...older] = lab.pipelines()
    assert.deepEqual(older, view.pipelines)
    assert.notEqual(newest?.sha, view.pipelines[0]?.sha, 'other content has another identity')
    const failure = lab.failures().find((item) => item.spec.title === 'Saldo depois de cancelar')
    assert.deepEqual(failure?.history, [], 'results of another specification are not its history')
  } finally {
    await lab.close()
  }
})

test('an old failure is investigated with the specification that it used', async (t) => {
  const { folder } = await recorded(t)
  const { lab, contexts } = reopen(t, folder)
  try {
    const id = lab.investigate(balance)
    await lab.idle()
    const view = lab.investigation(id)
    const [original] = suite()
    assert.ok(original)
    assert.equal(view?.status, 'done')
    assert.deepEqual(view.failure.spec, original)
    assert.equal(view.failure.run.digest, digestOf(original))
    for (const check of view.checks) assert.equal(check.run.digest, digestOf(original))
    assert.equal(contexts.length, 2)
    for (const context of contexts) assert.doesNotMatch(context, /reescrita|R\$ 1"/)
  } finally {
    await lab.close()
  }
})

test('a record of the first version gets its specifications while they can be proved', async (t) => {
  const { folder, view } = await recorded(t)
  rewrite(folder, withoutSuite)
  // Same automation as when it ran: the opening keeps the specifications.
  const { lab: first } = reopen(t, folder, suite())
  assert.deepEqual(first.pipelines(), view.pipelines)
  const old = sha256(JSON.stringify([42, '4.18.2', suite()])).slice(0, 7)
  assert.equal(first.pipelines()[0]?.sha, old, 'the identity shown by the first version stays')
  await first.close()
  const { lab } = reopen(t, folder)
  try {
    assert.deepEqual(lab.pipelines(), view.pipelines)
    assert.deepEqual(await lab.source.detail(project, 2, true), view.detail)
    assert.equal(lab.failure(balance)?.spec.title, 'Saldo zerado após o cancelamento')
  } finally {
    await lab.close()
  }
})

test('without a proved specification the comparison is refused and nothing is guessed', async (t) => {
  const { folder } = await recorded(t)
  rewrite(folder, withoutSuite)
  const { lab, contexts } = reopen(t, folder)
  try {
    assert.throws(() => lab.investigate(balance), /não foi guardada/)
    assert.throws(() => lab.investigate('2-outra'), /não encontrada/)
    assert.equal(lab.failure(balance), undefined)
    const { tests } = await lab.source.detail(project, 2, true)
    assert.equal(tests?.[0]?.name, 'saldo-apos-cancelamento')
    assert.equal(tests[0].status, 'failed')
    const before = lab.pipelines()
    lab.execute()
    await lab.idle()
    assert.deepEqual(lab.pipelines().slice(1), before)
    assert.equal(contexts.length, 0)
    assert.equal(lab.investigations().length, 0)
  } finally {
    await lab.close()
  }
})

test('a failure of another version of the product is not compared with the installed one', async (t) => {
  const { folder } = await recorded(t)
  rewrite(folder, (run) => ({
    ...run,
    version: '4.18.1',
    tests: run.tests.map((item) => ({ ...item, version: '4.18.1' })),
  }))
  const { lab, contexts } = reopen(t, folder, suite())
  try {
    assert.ok(lab.failure(balance), 'the evidence stays readable')
    assert.throws(() => lab.investigate(balance), /versão 4\.18\.1.*usa a 4\.18\.2/)
    assert.equal(contexts.length, 0)
  } finally {
    await lab.close()
  }
})
