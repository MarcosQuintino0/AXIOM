import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, symlinkSync, unlinkSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { digest, now, read, save } from '../src/core/store.mjs'
import { close, experiment } from '../src/modules/investigation.mjs'
import { lifecycle } from '../src/modules/lifecycle.mjs'
import { suite } from '../src/modules/suite.mjs'
import { review } from '../src/modules/review.mjs'
import { runExperiment } from '../src/tools/browser.mjs'

const exec = promisify(execFile)
const preparation = [
  { action: 'click', target: '#prepare' },
  { action: 'wait', target: '#ready[data-loaded]' },
  { action: 'assert', actual: { target: '#ready' }, operator: 'equals', expected: 'Pronto' },
]
const reproduction = [
  { action: 'assert', actual: { target: '#ready' }, operator: 'equals', expected: 'Pronto' },
  { action: 'assert', actual: { target: '#status' }, operator: 'equals', expected: 'Salvo' },
]

async function fixture(t, status, preparationWorks = true) {
  let ready = false
  const server = createServer((request, response) => {
    if (request.url === '/seed' && request.method === 'POST') {
      ready = preparationWorks
      response.end(JSON.stringify(ready))
      return
    }
    response.setHeader('content-type', 'text/html; charset=utf-8')
    response.end(`<!doctype html><title>Massa local</title>
      <button id="prepare">Preparar</button><p id="ready">${ready ? 'Pronto' : 'Vazio'}</p>
      <p id="status">${status}</p><p id="unrelated">${status}</p>
      <script>
        document.querySelector('#prepare').onclick = async () => {
          const response = await fetch('/seed', { method: 'POST' })
          const ready = document.querySelector('#ready')
          ready.textContent = await response.json() ? 'Pronto' : 'Vazio'
          ready.dataset.loaded = 'yes'
        }
      </script>`)
  })
  t.after(() => new Promise((done) => server.close(done)))
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  return `http://127.0.0.1:${server.address().port}/`
}

test('registra chamado, compara versões com preparação e gera regressão executável', async (t) => {
  const url = await fixture(t, 'Pendente')
  const fixed = await fixture(t, 'Salvo')
  const incomplete = await fixture(t, 'Salvo', false)
  const root = await mkdtemp(join(tmpdir(), 'qa-lifecycle-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const dir = join(root, '.qa')
  const ctx = {
    root, dir, flush() {},
    state: { id: 'test-session', opened: now(), runs: [], hypotheses: [] },
    mission: { url, prompt: 'Validar persistência de registro', mode: 'explore', environment: 'lab', authorized: true, version: 'v1' },
  }
  const plan = {
    hypothesis: 'O estado do registro é preservado', expected: 'Salvo', source: 'Regra de persistência',
    alternative: 'A massa ainda não foi preparada', steps: reproduction,
  }
  const setup = await experiment(ctx, { steps: preparation }, runExperiment)
  assert.equal(setup.status, 'passed', JSON.stringify(setup.error))
  const original = await experiment(ctx, plan, runExperiment)
  assert.equal(original.status, 'failed', JSON.stringify(original.error))
  const replay = await experiment(ctx, { replay: original.id }, runExperiment)
  assert.equal(replay.status, 'failed', JSON.stringify(replay.error))
  const finding = {
    title: 'Estado salvo volta a aparecer como pendente', steps: 'Preparar com E1 e abrir o registro',
    expected: 'Salvo', observed: 'Pendente', source: 'Regra de persistência', impact: 'Estado incorreto após reabrir',
    alternative: 'Massa despreparada', run: original.id, replay: replay.id,
  }
  close(ctx, { summary: 'Um defeito confirmado em reprodução', findings: [finding, finding], limitations: [], discarded: [] })
  await assert.rejects(lifecycle(ctx, 'bug', 'F1'), /revisão confirmada/)
  const decision = {
    finding: 'F1', verdict: 'confirmed', reviewer: 'Revisora', reason: 'Estado incorreto persistiu',
    reproduction: 'Sessão independente repetiu o caso de persistência com massa sintética',
  }
  review(ctx, decision)
  review(ctx, { ...decision, finding: 'F2' })
  const bug = await lifecycle(ctx, 'bug', 'F1')
  assert.equal(bug.status, 'open')
  assert.equal((await lifecycle(ctx, 'bug', 'F1')).history.length, 1)
  assert.match(readFileSync(bug.markdown, 'utf8'), /\.\.\/\.\.\/E1\/result.json/)
  await assert.rejects(lifecycle(ctx, 'bug', 'F2'), /Já existe um chamado/)
  const input = { url: fixed, version: 'v2', setup: 'Restaurar a massa local antes de preparar', prerequisites: [setup.id] }
  await assert.rejects(lifecycle(ctx, 'retest', 'F1', { ...input, prerequisites: [] }), /preparação|execuções auxiliares/)
  await assert.rejects(lifecycle(ctx, 'retest', 'F1', { ...input, url: 'https://example.org/' }), /URL HTTP/)
  assert.equal((await lifecycle(ctx, 'retest', 'F1', { ...input, url: incomplete })).status, 'retest-inconclusive')
  const retest = await lifecycle(ctx, 'retest', 'F1', input)
  assert.equal(retest.status, 'fixed', JSON.stringify(retest))
  assert.equal(retest.prepared[0].id, setup.id)
  assert.equal((await lifecycle(ctx, 'retest', 'F1')).status, 'fixed')

  const automation = {
    title: 'Mostra o estado salvo ao reabrir', reviewer: 'Revisora',
    rationale: 'A última comparação mede o estado do mesmo registro depois de preparar a massa',
    fixture: 'Criar um registro sintético por execução', synthetic: true,
    steps: [...preparation, { action: 'reload' }, reproduction[1]],
  }
  const file = join(root, 'qa-regressions', 'f1.test.mjs')
  for (const output of ['frontend/test.test.mjs', 'backend/test.test.mjs', 'qa-regressions/../backend/test.test.mjs']) {
    await assert.rejects(lifecycle(ctx, 'automate', 'F1', { ...automation, output }), /qa-regressions/)
    assert.equal(existsSync(join(root, output)), false)
  }
  await assert.rejects(lifecycle(ctx, 'automate', 'F1', { ...automation, fixture: 'qa@example.org' }), /dados sensíveis/)
  const weak = await lifecycle(ctx, 'automate', 'F1', {
    ...automation, steps: [...preparation, { ...reproduction[1], expected: 'Inexistente' }],
  })
  assert.equal(weak.status, 'validation-failed')
  const unrelated=await lifecycle(ctx,'automate','F1',{
    ...automation, steps:[...preparation, { ...reproduction[1], actual:{target:'#unrelated'} }],
  })
  assert.equal(unrelated.status,'validation-failed')
  assert.equal(existsSync(file), false)
  const generated = await lifecycle(ctx, 'automate', 'F1', automation)
  assert.equal(generated.status, 'validated', JSON.stringify(generated))
  assert.equal(generated.testHash, digest(readFileSync(file)))
  unlinkSync(file)
  assert.equal((await lifecycle(ctx, 'automate', 'F1', automation)).test, generated.test)
  assert.equal(generated.testHash, digest(readFileSync(file)))
  mkdirSync(join(root, 'node_modules'))
  symlinkSync(fileURLToPath(new URL('../', import.meta.url)), join(root, 'node_modules', 'qa-intelligence'), 'junction')
  const { NODE_TEST_CONTEXT: _parentRunner, ...env } = process.env
  const runGenerated = (baseUrl) => exec(process.execPath, ['--test', file], {
    cwd: root, env: { ...env, QA_BASE_URL: baseUrl }, timeout: 30_000,
  })
  await assert.rejects(runGenerated(url), (error) => error.code === 1 && /Regressão: failed na etapa 5/.test(error.stdout))
  await runGenerated(fixed)

  assert.equal((await suite(ctx)).selection.length,1)
  const approved=read(bug.json)
  const started=approved.history.find(r=>r.action==='retest'&&r.status==='started')
  save(bug.json,{...approved,history:[...approved.history,started]})
  assert.deepEqual((await suite(ctx)).selection,[])
  save(bug.json,approved)
  review(ctx,{...decision,verdict:'refuted'})
  assert.deepEqual((await suite(ctx)).selection,[])
  await assert.rejects(suite(ctx,{findings:['F1']}),/indisponível/)
  review(ctx,decision)

  const tampered = join(dir, original.id, 'result.json')
  save(tampered, { ...read(tampered), status: 'passed' })
  await assert.rejects(lifecycle(ctx, 'bug', 'F1'), /Evidência alterada/)
})
