import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdirSync, readFileSync, symlinkSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import type { TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'

import type { AnalysisSnapshot } from '../../src/contracts/evidence.js'
import { digest, now, read, save } from '../../src/core/store.js'
import type { RunContext } from '../../src/core/types.js'
import { close, experiment } from '../../src/modules/investigation.js'
import { lifecycle } from '../../src/modules/lifecycle.js'
import { release } from '../../src/modules/release.js'
import { review } from '../../src/modules/review.js'
import { suite } from '../../src/modules/suite.js'
import { runExperiment } from '../../src/tools/browser.js'
import { field, port, record, runFixture, stringValue } from './fixtures.js'

/** A JSON object loaded from a synthetic lifecycle artifact. */
export type Json = Record<string, unknown>

const preparation = [
  { action: 'click', target: '#prepare' },
  { action: 'wait', target: '#ready[data-loaded]' },
  { action: 'assert', actual: { target: '#ready' }, operator: 'equals', expected: 'Pronto' },
]
const reproduction = [
  { action: 'assert', actual: { target: '#ready' }, operator: 'equals', expected: 'Pronto' },
  { action: 'assert', actual: { target: '#status' }, operator: 'equals', expected: 'Salvo' },
]

/** The independent confirmation recorded for the synthetic finding. */
export const confirmation = {
  finding: 'F1',
  verdict: 'confirmed',
  reviewer: 'Revisora sintética',
  reason: 'Estado incorreto persistiu',
  reproduction: 'Sessão independente repetiu o caso com massa sintética',
}

/** Input for the permanent automation command; a published automation is returned as is. */
export const automationInput = {
  title: 'Mostra o estado salvo ao reabrir',
  reviewer: 'Revisora sintética',
  rationale: 'A comparação mede o estado do mesmo registro depois de preparar a massa',
  fixture: 'Criar um registro sintético por execução',
  synthetic: true,
  steps: [...preparation, { action: 'reload' }, reproduction[1]],
}

const analysis: AnalysisSnapshot = {
  changes: [
    {
      id: 'C1',
      source: 'src/registro.ts',
      repository: 'app',
      status: 'modified',
      layer: 'frontend',
    },
  ],
  risks: [],
  gaps: [],
  provenance: { repositories: [] },
}

/** Build release-notes input that claims the synthetic finding as fixed in a version. */
export function releaseInput(version = 'v2') {
  const entry = { type: 'fixed', text: 'Estado salvo ao reabrir', finding: 'F1', changes: ['C1'] }
  return { version, entries: [entry] }
}

async function syntheticApp(t: TestContext, status: string): Promise<string> {
  let ready = false
  const server = createServer((request, response) => {
    if (request.url === '/seed' && request.method === 'POST') {
      ready = true
      response.end('true')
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
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  return `http://127.0.0.1:${port(server)}/`
}

async function investigate(ctx: RunContext, pair: boolean) {
  const setup = await experiment(ctx, { steps: preparation }, runExperiment)
  assert.equal(setup.status, 'passed', JSON.stringify(field(setup, 'error')))
  const plan = {
    hypothesis: 'O estado do registro é preservado',
    expected: 'Salvo',
    source: 'Regra de persistência',
    alternative: 'A massa ainda não foi preparada',
    steps: reproduction,
  }
  const original = await experiment(ctx, plan, runExperiment)
  assert.equal(original.status, 'failed', JSON.stringify(field(original, 'error')))
  const replay = await experiment(ctx, { replay: original.id }, runExperiment)
  assert.equal(replay.status, 'failed', JSON.stringify(field(replay, 'error')))
  const finding = {
    title: 'Estado salvo volta a aparecer como pendente',
    steps: `Preparar com ${setup.id} e abrir o registro`,
    expected: 'Salvo',
    observed: 'Pendente',
    source: 'Regra de persistência',
    impact: 'Estado incorreto após reabrir',
    alternative: 'Massa despreparada',
    run: original.id,
    replay: replay.id,
  }
  const findings = [finding]
  if (pair) {
    const second = await experiment(
      ctx,
      { ...plan, hypothesis: 'Conferir outro registro' },
      runExperiment,
    )
    const repeat = await experiment(ctx, { replay: second.id }, runExperiment)
    findings.push({
      ...finding,
      title: 'Outro registro pendente',
      run: second.id,
      replay: repeat.id,
    })
  }
  close(ctx, { summary: 'Defeito confirmado', findings, limitations: [], discarded: [] })
  review(ctx, confirmation)
  return { setup: setup.id, original: original.id }
}

/** Link this checkout into a QA project under a package name, as npm does for a local folder. */
function installPackage(root: string, name: string) {
  mkdirSync(join(root, 'node_modules'))
  const checkout = fileURLToPath(new URL('../../', import.meta.url))
  symlinkSync(checkout, join(root, 'node_modules', name), 'junction')
}

/** Seal a synthetic finding with an approved retest and a validated automation. */
export async function fixedProject(t: TestContext, pair = false, installed?: string) {
  const broken = await syntheticApp(t, 'Pendente')
  const fixed = await syntheticApp(t, 'Salvo')
  const root = await mkdtemp(join(tmpdir(), 'qa-recheck-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  if (installed) installPackage(root, installed)
  const ctx = runFixture({
    root,
    dir: join(root, '.qa'),
    state: { id: 'recheck-session', opened: now(), runs: [], hypotheses: [] },
    mission: {
      url: broken,
      prompt: 'Validar persistência de registro',
      mode: 'explore',
      environment: 'lab',
      authorized: true,
      version: 'v1',
    },
  })
  const runs = await investigate(ctx, pair)
  const input = {
    url: fixed,
    version: 'v2',
    setup: 'Restaurar a massa',
    prerequisites: [runs.setup],
  }
  for (const id of pair ? ['F1', 'F2'] : ['F1']) {
    if (id === 'F2') review(ctx, { ...confirmation, finding: id })
    await lifecycle(ctx, 'bug', id)
    const retest = await lifecycle(ctx, 'retest', id, input)
    assert.equal(field(retest, 'status'), 'fixed', JSON.stringify(retest))
    const automation = await lifecycle(ctx, 'automate', id, automationInput)
    assert.equal(field(automation, 'status'), 'validated', JSON.stringify(automation))
  }
  ctx.state.analysis = analysis
  return { ctx, ...runs }
}

/** Copy the sealed project into an isolated directory so a test can alter it locally. */
export async function cloneProject(t: TestContext, base: RunContext): Promise<RunContext> {
  const parent = await mkdtemp(join(tmpdir(), 'qa-recheck-copy-'))
  t.after(() => rm(parent, { recursive: true, force: true }))
  const root = join(parent, 'project')
  cpSync(base.root, root, { recursive: true })
  return runFixture({
    root,
    dir: join(root, '.qa'),
    mission: { ...base.mission },
    state: structuredClone(base.state),
  })
}

function bugFile(ctx: RunContext): string {
  return join(ctx.dir, 'bugs', 'F1', 'bug.json')
}

function retestEntry(bug: Json, status = 'fixed'): Json {
  const history = bug.history
  assert.ok(Array.isArray(history), 'Expected a bug history')
  const items: unknown[] = history
  return record(
    items.findLast(
      (item) => field(item, 'action') === 'retest' && field(item, 'status') === status,
    ),
  )
}

/** Resolve a file inside the directory of the latest retest attempt. */
function retestFile(ctx: RunContext, relative: string): string {
  const receipt = stringValue(field(retestEntry(record(read(bugFile(ctx)))), 'receipt'))
  return join(dirname(join(dirname(bugFile(ctx)), receipt)), relative)
}

/** Read the latest retest receipt without verifying it. */
export function retestReceipt(ctx: RunContext): Json {
  return record(read(retestFile(ctx, 'receipt.json')))
}

/** Rewrite the latest retest receipt and reseal its digest in the bug history. */
export function resealReceipt(ctx: RunContext, edit: (receipt: Json) => Json): void {
  const file = bugFile(ctx)
  const bug = record(read(file))
  const entry = retestEntry(bug)
  const receipt = join(dirname(file), stringValue(entry.receipt))
  save(receipt, edit(record(read(receipt))))
  entry.receiptHash = digest(readFileSync(receipt))
  save(file, bug)
}

/** Alter both receipts consistently so the original sealed evidence must decide. */
export function resealPair(ctx: RunContext, edit: (receipt: Json) => Json): void {
  resealReceipt(ctx, edit)
  const file = bugFile(ctx)
  const bug = record(read(file))
  const entry = retestEntry(bug, 'started')
  const start = join(dirname(file), stringValue(entry.receipt))
  const updated = retestReceipt(ctx)
  const { comparison, baseline, fixed, prerequisites } = updated
  save(start, { ...record(read(start)), comparison, baseline, fixed, prerequisites })
  entry.receiptHash = digest(readFileSync(start))
  save(file, bug)
}

/** Rewrite a saved retest artifact and return the digest of its new bytes. */
export function rewriteArtifact(
  ctx: RunContext,
  relative: string,
  edit: (value: unknown) => unknown,
): string {
  const file = retestFile(ctx, relative)
  save(file, edit(read(file)))
  return digest(readFileSync(file))
}

/** Replace fields of the verification reference stored in a retest receipt. */
export function withVerification(receipt: Json, changes: Json): Json {
  return { ...receipt, verification: { ...record(receipt.verification), ...changes } }
}

/** Replace fields of the first preparation reference stored in a retest receipt. */
export function withPreparation(receipt: Json, changes: Json): Json {
  const prepared = receipt.prepared
  assert.ok(Array.isArray(prepared) && prepared.length > 0, 'Expected a recorded preparation')
  const items: unknown[] = prepared
  const [first, ...rest] = items
  return { ...receipt, prepared: [{ ...record(first), ...changes }, ...rest] }
}

/** Replace the step at a one-based position in a saved step list. */
export function replaceStep(steps: unknown, position: number, step: Json): Json[] {
  assert.ok(Array.isArray(steps), 'Expected saved steps')
  const items: unknown[] = steps
  return items.map((item, index) => (index === position - 1 ? step : record(item)))
}

/** Read the latest retest status through the public query; reading never grants credit. */
export async function queriedStatus(ctx: RunContext): Promise<unknown> {
  return field(await lifecycle(ctx, 'retest', 'F1'), 'status')
}

/** Assert that release notes, permanent automation and the suite all refuse fixed credit. */
export async function assertNoCredit(
  ctx: RunContext,
  version = 'v2',
  suiteMode: 'reject' | 'skip' = 'reject',
  proofError = /O reteste não comprova/,
): Promise<void> {
  const before = readFileSync(bugFile(ctx))
  assert.throws(() => release(ctx, releaseInput(version)), proofError)
  assert.equal(existsSync(join(ctx.dir, 'release.json')), false)
  await assert.rejects(lifecycle(ctx, 'automate', 'F1', automationInput), proofError)
  if (suiteMode === 'skip') assert.ok(!(await suite(ctx)).selection.some(({ id }) => id === 'F1'))
  else await assert.rejects(suite(ctx), proofError)
  assert.deepEqual(readFileSync(bugFile(ctx)), before)
}

/** Assert that every consumer accepts the approved retest of an untouched project. */
export async function assertCredit(ctx: RunContext): Promise<void> {
  const notes = release(ctx, releaseInput())
  assert.deepEqual(
    notes.entries.map(({ finding }) => finding),
    ['F1'],
  )
  const automation = await lifecycle(ctx, 'automate', 'F1', automationInput)
  assert.equal(field(automation, 'status'), 'validated')
  assert.ok((await suite(ctx)).selection.some(({ id }) => id === 'F1'))
}
