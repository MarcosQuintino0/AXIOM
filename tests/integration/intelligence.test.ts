import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'

import { digest, save, withRun } from '../../src/core/store.js'
import { intelligence, type IntelligenceCommand } from '../../src/modules/intelligence.js'
import { remember } from '../../src/modules/library.js'
import { review } from '../../src/modules/review.js'
import { present } from '../support/fixtures.js'

function git(root: string, ...args: string[]) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', windowsHide: true }).trim()
}

async function fixture(t: TestContext) {
  const parent = await mkdtemp(path.join(tmpdir(), 'axiom-intelligence-'))
  const configured = process.env.QA_MEMORY_DIR
  process.env.QA_MEMORY_DIR = path.join(parent, 'library')
  t.after(async () => {
    if (configured === undefined) delete process.env.QA_MEMORY_DIR
    else process.env.QA_MEMORY_DIR = configured
    await rm(parent, { recursive: true, force: true })
  })
  const create = async (name: string, extras: Record<string, unknown> = {}) => {
    const root = path.join(parent, name)
    await mkdir(root)
    const mission = {
      project: 'Registro',
      version: 'v1',
      mode: 'explore',
      prompt: 'Validar o registro',
      url: 'http://127.0.0.1:3000',
      environment: 'lab',
      authorized: true,
      ...extras,
    }
    save(path.join(root, 'mission.json'), mission)
    const call = <Command extends IntelligenceCommand>(
      cmd: Command,
      input?: Record<string, unknown>,
    ) => withRun(root, cmd, (ctx) => intelligence(ctx, cmd, input))
    return { root, mission, call }
  }
  return { create, library: present(process.env.QA_MEMORY_DIR) }
}

test('indexes real Git history and documents by hash, explains risks and cites local commits', async (t) => {
  const { create } = await fixture(t)
  const { root, call } = await create('produto', {
    sources: ['register.mjs', 'consumer.mjs', 'register.test.mjs', 'package.json'],
    documents: ['spec.md'],
    repositories: [{ path: '.', name: 'produto', base: 'baseline', head: 'HEAD' }],
    rules: [
      {
        subject: 'Registro',
        scope: 'visitante',
        value: 'permitido',
        statement: 'Registro anônimo permitido.',
        source: 'spec.md',
        line: 1,
      },
      {
        subject: 'Registro',
        scope: 'visitante',
        value: 'bloqueado',
        statement: 'Registro visitante bloqueado.',
      },
      {
        subject: 'Registro',
        scope: 'administrador',
        value: 'permitido',
        statement: 'Registro de administrador permitido.',
      },
    ],
  })
  git(root, 'init', '-q')
  git(root, 'config', 'user.name', 'QA local')
  git(root, 'config', 'user.email', 'qa@example.invalid')
  git(root, 'config', 'core.autocrlf', 'false')
  await writeFile(path.join(root, 'spec.md'), '# O recibo de confirmação deve persistir\n')
  await writeFile(
    path.join(root, 'register.mjs'),
    "export function register(router) {\n  router.post('/register', handler)\n}\n",
  )
  await writeFile(
    path.join(root, 'consumer.mjs'),
    "import { register } from './register.mjs'\nexport const start = () => register()\n",
  )
  await writeFile(
    path.join(root, 'register.test.mjs'),
    "import { register } from './register.mjs'\n",
  )
  await writeFile(path.join(root, 'package.json'), '{"dependencies":{"client-parser":"^1.2.0"}}')
  git(
    root,
    'add',
    '--',
    'spec.md',
    'register.mjs',
    'consumer.mjs',
    'register.test.mjs',
    'package.json',
  )
  git(root, 'commit', '-qm', 'Base')
  const base = git(root, 'rev-parse', 'HEAD')
  git(root, 'tag', 'baseline')
  await writeFile(
    path.join(root, 'register.mjs'),
    "export function register(router) {\n  router.post('/register', permissionGuard, handler)\n}\n",
  )
  git(root, 'add', '--', 'register.mjs')
  git(root, 'commit', '-qm', 'Require permission for register')
  const head = git(root, 'rev-parse', 'HEAD')
  const graph = await call('graph', { limit: 100 })
  assert.equal(graph.index.persisted, true)
  assert.equal(graph.index.indexed, 6)
  assert.equal(graph.contradictions.length, 1)
  assert.deepEqual(
    present(graph.contradictions[0]).alternatives.map(({ value }) => value),
    ['permitido', 'bloqueado'],
  )
  assert.ok(graph.edges.some(({ kind }) => kind === 'imports'))
  assert.ok(
    graph.nodes.some(({ kind, label }) => kind === 'dependency' && label === 'client-parser'),
  )
  const selected = await call('graph', { query: 'recibo', limit: 3 })
  assert.equal(selected.revision, graph.revision)
  assert.equal(selected.index.reused, 6)
  assert.ok(
    selected.nodes.some(
      ({ kind, summary }) => kind === 'document-excerpt' && summary?.includes('recibo'),
    ),
  )
  assert.ok(selected.nodes.length <= 3)
  assert.equal((await call('graph', { query: 'KumquatInexistente' })).nodes.length, 0)

  const predicted = await call('predict', { query: 'permission register' })
  const risk = present(predicted.risks.find(({ source }) => source === 'register.mjs'))
  assert.ok(
    risk.reasons.some(
      ({ kind, evidence }) =>
        kind === 'access' &&
        evidence.some(({ head: commit, line }) => commit === head && line === 2),
    ),
  )
  assert.equal(
    risk.score,
    risk.reasons.reduce((score, { points }) => score + points, 0),
  )
  assert.ok(risk.affected.some(({ source }) => source === 'consumer.mjs'))
  assert.deepEqual(risk.coverage, { status: 'unknown', linkedTests: ['register.test.mjs'] })

  const diagnosed = await call('diagnose', {
    symptom: 'permission register',
    files: ['register.mjs'],
    knownGood: base,
    knownBad: head,
  })
  assert.equal(present(diagnosed.candidates[0]).commit, head)
  assert.equal(present(diagnosed.candidates[0]).status, 'hypothesis')
  assert.equal(present(diagnosed.candidates[0]).confidence, 'low')
  assert.ok(
    present(diagnosed.candidates[0]).evidence.some(
      ({ kind, commit }) => kind === 'git-commit-path' && commit === head,
    ),
  )
  assert.ok(diagnosed.gaps.some(({ code }) => code === 'diagnosis-observed-failure-unavailable'))
  const outside = await call('diagnose', {
    symptom: 'permission register',
    files: ['.git/config', '../register.mjs'],
  })
  assert.equal(outside.candidates.length, 0)
  assert.ok(outside.gaps.some(({ code }) => code === 'diagnosis-file-outside-scope'))
  const reversed = await call('diagnose', {
    symptom: 'permission register',
    files: ['register.mjs'],
    knownGood: head,
    knownBad: base,
  })
  assert.ok(reversed.gaps.some(({ code }) => code === 'commit-range-unavailable-or-diverged'))
  assert.ok(reversed.candidates.every(({ kind }) => kind === 'area'))

  await writeFile(path.join(root, 'spec.md'), '# A confirmação agora mostra o protocolo\n')
  const edited = await call('graph', { query: 'protocolo' })
  assert.equal(edited.index.indexed, 1)
  assert.equal(edited.index.reused, 5)
  assert.notEqual(edited.revision, graph.revision)
  assert.ok(
    edited.invalidations.some(
      ({ kind, reason }) => kind === 'document-excerpt' && reason === 'superseded',
    ),
  )
  const sameRevision = await call('graph', { query: 'protocolo' })
  assert.equal(sameRevision.revision, edited.revision)
  assert.deepEqual(sameRevision.invalidations, edited.invalidations)
  await rm(path.join(root, 'spec.md'))
  const removed = await call('graph', { limit: 100 })
  assert.ok(removed.invalidations.some(({ kind }) => kind === 'document-excerpt'))
  assert.ok(removed.nodes.every(({ label }) => label !== 'spec.md'))
  assert.equal(removed.contradictions.length, 0)
  const state = JSON.parse(readFileSync(path.join(root, '.qa', 'state.json'), 'utf8'))
  assert.equal(state.intelligence.graph.artifact, 'intelligence-graph.json')
  assert.equal(state.intelligence.predict.risks, 1)
})

test('reads only metadata from the authorized schema projection', async (t) => {
  const { create } = await fixture(t)
  const { root, call } = await create('schema', {
    database: {
      path: 'local.sqlite',
      tables: { records: ['id', 'category', 'typo_column'], printable: ['category'] },
    },
  })
  const db = new DatabaseSync(path.join(root, 'local.sqlite'))
  db.exec(
    "CREATE TABLE records (id INTEGER PRIMARY KEY, category TEXT NOT NULL DEFAULT 'hidden_default_value', internal_column TEXT);",
  )
  db.exec(
    'CREATE TABLE unrelated (sensitive_key TEXT); CREATE VIEW printable AS SELECT category FROM records;',
  )
  db.exec("INSERT INTO records VALUES (7, 'hidden_row_value', 'hidden_internal_value');")
  db.close()
  const graph = await call('graph', { limit: 100 })
  const columns = graph.nodes.filter(({ kind }) => kind === 'schema-column')
  assert.deepEqual(columns.map(({ label }) => label).sort(), ['records.category', 'records.id'])
  assert.equal(present(columns.find(({ label }) => label.endsWith('.category'))).required, true)
  assert.ok(graph.gaps.some(({ code }) => code === 'database-schema-table-unavailable'))
  assert.ok(graph.gaps.some(({ code }) => code === 'database-schema-column-unavailable'))
  assert.doesNotMatch(
    JSON.stringify(graph),
    /hidden_.*_value|internal_column|sensitive_key|unrelated/,
  )
})

test('isolates a blind mission and another project and invalidates revoked or differently versioned history', async (t) => {
  const { create, library } = await fixture(t)
  const origin = await create('origem')
  const decision = {
    finding: 'F1',
    reviewer: 'Revisão independente',
    reproduction: 'checklist local',
    verdict: 'confirmed',
    reason: 'Resultado repetido com a mesma massa',
  }
  await withRun(origin.root, 'origem', (ctx) => {
    const report = {
      schema: 1,
      id: ctx.state.id,
      version: 'v1',
      findings: [{ id: 'F1', title: 'Regra Tangerina', impact: 'Impacto Tangerina' }],
    }
    const file = path.join(ctx.dir, 'report.json')
    save(file, report)
    ctx.state.closed = new Date().toISOString()
    ctx.state.reportHash = digest(readFileSync(file))
    review(ctx, decision)
    remember(ctx, {
      finding: 'F1',
      rule: 'Aplicar regra Tangerina',
      applies: 'Registro Tangerina',
      source: 'critério aprovado',
      version: 'v1',
      expires: '2090-01-01',
    })
  })
  const current = await create('atual')
  const active = await current.call('graph', { query: 'Tangerina' })
  assert.ok(active.nodes.some(({ kind }) => kind === 'rule'))
  assert.ok(
    active.nodes.some(({ kind, provenance }) => kind === 'finding' && provenance.reportHash),
  )
  const counter = await create('outro-projeto', { project: 'Outro' })
  assert.equal((await counter.call('graph', { query: 'Tangerina' })).nodes.length, 0)
  const otherVersion = await create('outra-versao', { version: 'v2' })
  const stale = await otherVersion.call('graph', { query: 'Tangerina' })
  assert.ok(stale.nodes.some(({ kind, version }) => kind === 'finding' && version === 'v1'))
  assert.ok(stale.nodes.every(({ kind }) => kind !== 'rule'))
  await assert.rejects(
    otherVersion.call('graph', { query: 'Tangerina', version: 'v1' }),
    /versão declarada/,
  )

  const blind = await create('cego', { blind: true })
  const blindResult = await blind.call('graph', { query: 'Tangerina' })
  assert.equal(blindResult.nodes.length, 0)
  assert.equal(blindResult.index.persisted, false)
  assert.ok(blindResult.gaps.some(({ code }) => code === 'blind-history-disabled'))
  assert.equal(existsSync(path.join(blind.root, '.qa', 'intelligence-graph.json')), false)
  assert.ok(existsSync(path.join(library, digest('Registro'), 'intelligence-v1.sqlite')))

  await withRun(origin.root, 'revogar', (ctx) => review(ctx, { ...decision, verdict: 'refuted' }))
  const revoked = await current.call('graph', { query: 'Tangerina' })
  assert.equal(revoked.nodes.length, 0)
  assert.ok(
    revoked.invalidations.some(
      ({ kind, reason }) => kind === 'rule' && reason === 'confirmation-unavailable',
    ),
  )
  assert.ok(revoked.gaps.some(({ code }) => code === 'history-confirmation-unavailable'))
})
