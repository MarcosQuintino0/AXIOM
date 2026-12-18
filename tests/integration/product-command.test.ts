import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { main } from '../../src/cli.js'
import { ingestKnowledge } from '../../src/context/knowledge/index.js'

function setup(t: TestContext, access = 'record') {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'product-cli-')))
  const previous = process.env.QA_PRODUCT_REGISTRY
  t.after(() => {
    if (previous === undefined) delete process.env.QA_PRODUCT_REGISTRY
    else process.env.QA_PRODUCT_REGISTRY = previous
    rmSync(base, { recursive: true, force: true })
  })
  const workspace = join(base, 'team')
  const home = join(base, 'products', 'retail')
  const registry = join(base, 'registry.json')
  const delivery = {
    organization: 'south',
    product: 'billing',
    version: '2',
    environment: 'lab',
    profile: 'web',
    components: { api: 'r2' },
  }
  const mission = {
    url: 'http://127.0.0.1:3311',
    mode: 'ticket',
    prompt: 'Verificar o prazo das devoluções',
    authorized: true,
    blind: false,
    environment: 'lab',
    project: 'billing',
    version: '2',
    mapDelivery: delivery,
    documents: ['manual.md'],
    ticket: { title: 'Prazo das devoluções', description: 'Procure bugs' },
  }
  const scope = {
    organization: 'south',
    product: 'billing',
    version: '2',
    asOf: '2026-07-01',
    sources: ['manual'],
    blind: false,
  }
  const json = (path: string, data: unknown) => writeFileSync(path, JSON.stringify(data))
  const session = (id: string, overrides = {}) => {
    const root = join(workspace, 'missions', id)
    mkdirSync(root, { recursive: true })
    json(join(root, 'mission.json'), { ...mission, ...overrides })
    writeFileSync(join(root, 'manual.md'), 'Prazo das devoluções em dias')
    json(join(root, 'report-input.json'), {
      summary: 'Sem evidência de falha',
      findings: [],
      discarded: [],
      limitations: ['Sem execução'],
    })
    return root
  }
  mkdirSync(home, { recursive: true })
  json(registry, {
    schema: 1,
    products: [{ id: 'retail', workspace, access, delivery, integrations: [] }],
  })
  json(join(home, 'scope.json'), scope)
  json(join(home, 'catalog.json'), {
    products: [
      {
        organization: 'south',
        product: 'billing',
        name: 'Billing',
        version: '2',
        sources: [{ kind: 'stored', id: 'manual' }],
      },
    ],
  })
  ingestKnowledge(home, scope, {
    items: [
      {
        id: 'term',
        source: 'manual',
        kind: 'rule',
        line: 1,
        origin: 'manual.md',
        version: '2',
        text: 'Prazo das devoluções de 45 dias',
      },
    ],
  })
  process.env.QA_PRODUCT_REGISTRY = registry
  return { session, home, workspace }
}

type Brief = {
  status: string
  workflow: { skill: string; manual: string }[]
  knowledge: { results: { task: string; hits: { id: string }[] }[] }
  observations: { session: string }[]
  executionRequested: boolean
  executionStarted: boolean
  impact: { gaps: unknown[] }
  local: { excerpts: unknown[] }
}

test('a merge request prepares local impact without starting an investigation or writing a session', async (t) => {
  const { session } = setup(t)
  const root = session('alpha')
  const brief = await main<Brief>(root, [
    'product',
    'avalie esse merge e veja os impactos dele no sistema',
  ])
  assert.equal(brief.status, 'prepared')
  assert.deepEqual(
    brief.workflow.map((x) => x.skill),
    ['qa-impacto'],
  )
  assert.ok(brief.workflow.every((x) => existsSync(x.manual)))
  assert.equal(brief.executionRequested, false)
  assert.equal(brief.executionStarted, false)
  assert.ok(brief.impact.gaps.length)
  assert.ok(brief.local.excerpts.length)
  assert.equal(existsSync(join(root, '.qa')), false)
})

test('an authorized close becomes a receipt in a new mission and never changes the rule', async (t) => {
  const { session } = setup(t)
  const first = session('alpha')
  const result = await main<{ id: string; productReceipt: { status: string } }>(first, [
    'close',
    join(first, 'report-input.json'),
  ])
  assert.equal(result.productReceipt.status, 'recorded')
  const next = session('beta')
  const brief = await main<Brief>(next, [
    'product',
    'olhe esse chamado e monte um plano de testes e veja quais impactos tem no sistema e procure bugs',
  ])
  assert.deepEqual(
    brief.workflow.map((x) => x.skill),
    ['qa-impacto', 'qa-planejar', 'qa-investigar'],
  )
  assert.equal(brief.executionRequested, false)
  assert.equal(brief.executionStarted, false)
  assert.deepEqual(
    brief.observations.map((x) => x.session),
    [result.id],
  )
  assert.deepEqual(
    brief.knowledge.results.map((x) => [x.task, x.hits.map((h) => h.id)]),
    [
      ['plan', ['term']],
      ['investigate', ['term']],
    ],
  )
  assert.ok(!JSON.stringify(brief).includes('Sem evidência de falha'))
})

test('no profile, blind mission or unknown intent cannot start the product workflow', async (t) => {
  const { session, workspace } = setup(t)
  const root = session('blind', { blind: true })
  await assert.rejects(main(root, ['product', 'analise o merge']), /Blind/)
  assert.deepEqual(await main(root, ['product', '']), { status: 'clarify', reason: 'request' })
  assert.deepEqual(await main(workspace, ['product', 'oi']), {
    status: 'clarify',
    reason: 'intent',
  })
  delete process.env.QA_PRODUCT_REGISTRY
  assert.deepEqual(await main(root, ['product', 'analise o merge']), {
    status: 'clarify',
    reason: 'workspace',
  })
})

test('read-only close never creates a product journal', async (t) => {
  const { session, home } = setup(t, 'read')
  const root = session('reader')
  const result = await main<{ productReceipt: { status: string } }>(root, [
    'close',
    join(root, 'report-input.json'),
  ])
  assert.equal(result.productReceipt.status, 'disabled')
  assert.equal(existsSync(join(home, '.qa', 'journal')), false)
})

test('a registry failure after close preserves the sealed report', async (t) => {
  const { session } = setup(t)
  const root = session('invalid')
  writeFileSync(process.env.QA_PRODUCT_REGISTRY ?? '', '{}')
  const result = await main<{ productReceipt: unknown }>(root, [
    'close',
    join(root, 'report-input.json'),
  ])
  assert.deepEqual(result.productReceipt, { status: 'unavailable', reportClosed: true })
  assert.ok(existsSync(join(root, '.qa', 'report.json')))
})

test('ordinary sessions close without a product registry', async (t) => {
  const { session } = setup(t)
  const root = session('ordinary')
  delete process.env.QA_PRODUCT_REGISTRY
  const result = await main<{ productReceipt?: unknown }>(root, [
    'close',
    join(root, 'report-input.json'),
  ])
  assert.equal(result.productReceipt, undefined)
})

test('independent review gets only a manual, no prior observations or knowledge', async (t) => {
  const { session } = setup(t)
  const root = session('review')
  const brief = await main<Brief>(root, ['product', 'revise o achado de ontem'])
  assert.equal(brief.status, 'independent-review')
  assert.deepEqual(Object.keys(brief).sort(), [
    'executionRequested',
    'executionStarted',
    'status',
    'workflow',
  ])
  assert.deepEqual(await main(root, ['product', 'revise o achado e veja o impacto']), {
    status: 'clarify',
    reason: 'separate-review',
  })
})

test('impact uses only the two local revisions in the mission and leaves the repository intact', async (t) => {
  const { session } = setup(t)
  const root = session('local', {
    repositories: [{ name: 'app', path: 'app', base: 'baseline', head: 'HEAD' }],
  })
  const repo = join(root, 'app')
  mkdirSync(repo)
  const git = (...args: string[]) =>
    execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', windowsHide: true }).trim()
  git('init', '-q')
  for (const days of [30, 45]) {
    writeFileSync(join(repo, 'prazo.ts'), 'export const prazo = ' + days + '\n')
    git('add', 'prazo.ts')
    git(
      '-c',
      'user.name=QA',
      '-c',
      'user.email=qa@example.invalid',
      'commit',
      '-qm',
      'prazo ' + days,
    )
  }
  git('branch', 'baseline', 'HEAD~1')
  const before = git('rev-parse', 'HEAD')
  const brief = await main<{ impact: { changes: unknown[]; repositories: unknown[] } }>(root, [
    'product',
    'avalie esse merge',
  ])
  assert.equal(brief.impact.repositories.length, 1)
  assert.equal(brief.impact.changes.length, 1)
  assert.match(JSON.stringify(brief.impact.changes), /prazo[.]ts/)
  assert.equal(git('rev-parse', 'HEAD'), before)
  assert.equal(git('status', '--porcelain'), '')
})

test('an isolated reviewer without the registry cannot get context even with an investigation cue', async (t) => {
  const { session } = setup(t)
  const root = session('isolated')
  delete process.env.QA_PRODUCT_REGISTRY
  assert.deepEqual(await main(root, ['product', 'procure falhas na evidência']), {
    status: 'clarify',
    reason: 'workspace',
  })
})
