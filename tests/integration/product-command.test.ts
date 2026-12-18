import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { main } from '../../src/cli.js'
import { AmbiguousProduct, resolveProduct } from '../../src/cli/product/profile.js'
import { ingestKnowledge } from '../../src/context/knowledge/index.js'
import { loadMission } from '../../src/core/session/mission.js'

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

test('three pilot requests prepare distinct plans without starting tests or writing a session', async (t) => {
  const { session, workspace } = setup(t)
  const root = session('pilot')
  type Plan = { plan: { mode: string; grantsAccess: boolean; steps: { skill: string }[] } }
  const analysis = await main<Brief & Plan>(root, ['product', 'analise o chamado'])
  assert.equal(analysis.status, 'prepared')
  assert.equal(analysis.plan.mode, 'analysis')
  assert.deepEqual(
    analysis.plan.steps.map((x) => x.skill),
    ['qa-planejar'],
  )
  const run = await main<Brief & Plan>(root, ['product', 'procure bugs e execute os testes'])
  assert.equal(run.plan.mode, 'execution')
  assert.equal(run.executionRequested, true)
  for (const brief of [analysis, run]) {
    assert.equal(brief.executionStarted, false)
    assert.equal(brief.plan.grantsAccess, false)
  }
  assert.equal(existsSync(join(root, '.qa')), false)
  assert.deepEqual(await main(join(workspace, '..'), ['product', 'analise o chamado']), {
    status: 'clarify',
    reason: 'workspace',
  })
})

type Resume = {
  status: string
  session: {
    phase: string
    session: string | null
    budget: { reservation: string }
    pending: { kind: string; next: string }[]
    report: { path: string; sealed: boolean } | null
  }
  executionStarted: boolean
  knowledge: { status: string }
}

function interrupt(root: string, id = 'interrupted-1') {
  const { hash } = loadMission(join(root, 'mission.json'))
  mkdirSync(join(root, '.qa'), { recursive: true })
  const state = {
    schema: 1,
    id,
    missionHash: hash,
    opened: new Date().toISOString(),
    runs: [{ id: 'run-1', status: 'passed', steps: 2 }],
    events: [{ command: 'run', status: 'ok' }],
    hypotheses: [],
    contextCalls: 0,
  }
  const file = join(root, '.qa', 'state.json')
  writeFileSync(file, JSON.stringify(state))
  return file
}

test('an interrupted mission resumes twice read-only, reusing the session and budget', async (t) => {
  const { session } = setup(t)
  const root = session('paused')
  assert.deepEqual(await main(root, ['product', 'retome a missão']), {
    status: 'clarify',
    reason: 'no-session',
  })
  assert.equal(existsSync(join(root, '.qa')), false)
  const file = interrupt(root)
  const before = readFileSync(file)
  const first = await main<Resume>(root, ['product', 'retome a missão'])
  const second = await main<Resume>(root, ['product', 'retome a missão'])
  assert.equal(first.status, 'resume')
  for (const view of [first, second]) {
    assert.equal(view.session.phase, 'interrupted')
    assert.equal(view.session.session, 'interrupted-1')
    assert.equal(view.session.budget.reservation, 'reused')
    assert.deepEqual(view.session.pending, [{ kind: 'continue-session', next: 'continue' }])
    assert.equal(view.executionStarted, false)
  }
  assert.deepEqual(readFileSync(file), before)
  assert.deepEqual(readdirSync(join(root, '.qa')), ['state.json'])
})

test('an unavailable collection is an explicit pending item, never a lost report', async (t) => {
  const { session, home } = setup(t)
  const root = session('closed')
  const closed = await main<{ id: string }>(root, ['close', join(root, 'report-input.json')])
  const journal = readdirSync(join(home, '.qa', 'journal'))
  const recorded = await main<Resume>(root, ['product', 'retome a missão'])
  assert.equal(recorded.session.phase, 'recorded')
  assert.equal(recorded.session.session, closed.id)
  assert.equal(recorded.session.report?.sealed, true)
  assert.deepEqual(recorded.session.pending, [])
  writeFileSync(join(home, 'catalog.json'), '{')
  assert.deepEqual(await main(session('empty'), ['product', 'retome a missão']), {
    status: 'clarify',
    reason: 'no-session',
  })
  const again = await main<Resume>(root, ['product', 'retome a missão'])
  assert.equal(again.knowledge.status, 'unavailable')
  assert.ok(existsSync(again.session.report?.path ?? ''))
  assert.deepEqual(again.session.pending, [{ kind: 'knowledge-unavailable', next: 'none' }])
  assert.deepEqual(readdirSync(join(home, '.qa', 'journal')), journal)
})

test('ambiguous profiles ask for clarification only at the product entry', async (t) => {
  const { session } = setup(t)
  const root = session('twin')
  const registry = process.env.QA_PRODUCT_REGISTRY ?? ''
  const data = JSON.parse(readFileSync(registry, 'utf8')) as { products: { id: string }[] }
  data.products.push({ ...data.products[0], id: 'retail-twin' } as { id: string })
  writeFileSync(registry, JSON.stringify(data))
  assert.deepEqual(await main(root, ['product', 'retome a missão']), {
    status: 'clarify',
    reason: 'product',
  })
  assert.throws(() => resolveProduct(root), AmbiguousProduct)
})

test('a session of one product is never resumed from another product', async (t) => {
  const { session, workspace } = setup(t)
  const first = session('shared')
  interrupt(first, 'retail-session')
  const base = join(workspace, '..')
  const other = join(base, 'ledger-team')
  const home = join(base, 'products', 'ledger')
  const delivery = {
    organization: 'south',
    product: 'ledger',
    version: '1',
    environment: 'lab',
    profile: 'web',
    components: { api: 'r1' },
  }
  const root = join(other, 'missions', 'shared')
  mkdirSync(root, { recursive: true })
  mkdirSync(home, { recursive: true })
  writeFileSync(join(root, 'manual.md'), 'Prazo das devoluções em dias')
  const mission = JSON.parse(readFileSync(join(first, 'mission.json'), 'utf8')) as object
  writeFileSync(
    join(root, 'mission.json'),
    JSON.stringify({ ...mission, project: 'ledger', version: '1', mapDelivery: delivery }),
  )
  writeFileSync(
    join(home, 'scope.json'),
    JSON.stringify({
      organization: 'south',
      product: 'ledger',
      version: '1',
      asOf: '2026-07-01',
      sources: ['manual'],
      blind: false,
    }),
  )
  const registry = process.env.QA_PRODUCT_REGISTRY ?? ''
  const data = JSON.parse(readFileSync(registry, 'utf8')) as { products: object[] }
  data.products.push({
    id: 'ledger',
    workspace: other,
    access: 'record',
    delivery,
    integrations: [],
  })
  writeFileSync(registry, JSON.stringify(data))
  assert.deepEqual(await main(root, ['product', 'retome a missão']), {
    status: 'clarify',
    reason: 'no-session',
  })
  interrupt(root, 'ledger-session')
  const second = await main<Resume & { product: string }>(root, ['product', 'retome a missão'])
  assert.equal(second.product, 'ledger')
  assert.equal(second.session.session, 'ledger-session')
  const own = await main<Resume & { product: string }>(first, ['product', 'retome a missão'])
  assert.equal(own.product, 'retail')
  assert.equal(own.session.session, 'retail-session')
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

test('read-only profiles do not mistake disabled receipts for unavailable knowledge', async (t) => {
  const { session } = setup(t, 'read')
  const root = session('read-only')
  await main(root, ['close', join(root, 'report-input.json')])
  const result = await main<Resume>(root, ['product', 'retome a missão'])
  assert.equal(result.session.phase, 'closed')
  assert.deepEqual(result.session.pending, [])
})

test('resume finds the matching receipt outside the twenty newest observations', async (t) => {
  const { session } = setup(t)
  const first = session('oldest')
  await main(first, ['close', join(first, 'report-input.json')])
  for (let i = 0; i < 20; i++) {
    const later = session('later-' + i)
    await main(later, ['close', join(later, 'report-input.json')])
  }
  const current = await main<Brief>(session('latest'), ['product', 'procure bugs'])
  assert.equal(current.observations.length, 20)
  const resumed = await main<Resume>(first, ['product', 'retome a missão'])
  assert.ok(!current.observations.some((entry) => entry.session === resumed.session.session))
  assert.equal(resumed.session.phase, 'recorded')
  assert.deepEqual(resumed.session.pending, [])
})
