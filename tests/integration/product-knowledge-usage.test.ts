import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { type KnowledgeLookup, observeLookup } from '../../src/cli/product/usage.js'
import {
  ingestKnowledge,
  type KnowledgeDecision,
  type KnowledgeView,
} from '../../src/context/knowledge/index.js'
import { lineId } from '../../src/context/knowledge/merge.js'
import { applyPreview, preview, readCollection } from '../../src/context/knowledge/onboarding.js'
import { loadMission } from '../../src/core/session/mission.js'
import { taskContext } from '../../src/modules/knowledge/task.js'
import { present, record } from '../support/fixtures.js'
import { decision, operationalLab, rule } from '../support/operational-fixtures.js'

const planAndSearch = 'monte um plano de testes e procure bugs'
const resumeRequest = 'retome a missão de excluir registro'

type Lab = ReturnType<typeof operationalLab>

interface Usage {
  outcome: string
  route: string
  counts: Record<string, number>
  durationMs: number
}

interface Reply {
  status: string
  knowledge: {
    status: string
    results?: { hits: unknown[]; conflicts: unknown[]; gaps: unknown[]; alerts?: unknown[] }[]
  }
  knowledgeUsage?: Usage
}

/** Run the real CLI in its own process. An undefined flag removes the variable. */
function invoke(root: string, request: string, flag?: string, env: NodeJS.ProcessEnv = {}) {
  return spawnSync(
    process.execPath,
    ['--import', 'tsx', 'src/cli.ts', '--root', root, 'product', request],
    {
      encoding: 'utf8',
      env: { ...process.env, QA_KNOWLEDGE_PILOT: undefined, QA_KNOWLEDGE_USAGE: flag, ...env },
      timeout: 60000,
    },
  )
}

function reply(root: string, request: string, flag?: string, env?: NodeJS.ProcessEnv): Reply {
  const result = invoke(root, request, flag, env)
  assert.equal(result.status, 0, result.stderr)
  return JSON.parse(result.stdout)
}

function usageOf({ knowledgeUsage }: Reply) {
  assert.ok(knowledgeUsage)
  return knowledgeUsage
}

const storedSources = ['rules', 'decisions', 'coverage'].map((id) => ({ kind: 'stored', id }))

function writeCatalog({ home, scope }: Lab, sources: object[] = storedSources) {
  const { organization, product, version } = scope
  const entry = { organization, product, version, name: 'Synthetic records', sources }
  writeFileSync(join(home, 'catalog.json'), JSON.stringify({ products: [entry] }))
}

function refute({ home, scope }: Lab, view: KnowledgeView, parent: string, id: string) {
  const review = decision(view, parent)
  const refuted: KnowledgeDecision = {
    ...review,
    id,
    review: { ...review.review, verdict: 'refuted' },
  }
  ingestKnowledge(home, scope, { items: [refuted] })
}

/** Two contradictory rules, one refuted by a review, and one granted source without records. */
function disputedLab(t: TestContext) {
  const lab = operationalLab(t)
  const view = ingestKnowledge(lab.home, lab.scope, {
    items: [rule('rule-30', '30 dias'), rule('rule-45', '45 dias')],
  })
  refute(lab, view, 'rule-30', 'review-rule-30')
  writeCatalog(lab)
  return lab
}

const inflected = lineId('rules', 4)

/**
 * Give each pilot option something to add. Without them, only the first line matches: the second
 * continues it, the third defines its term, and the fourth uses a plural and has a refutation.
 */
function pilotLab(t: TestContext) {
  const lab = operationalLab(t)
  const { home, scope } = lab
  const lines = [
    'Excluir registro envia os dados ao arquivo morto.',
    'Exceto pedido faturado.',
    'Arquivo morto é a pasta sintética de retenção.',
    'Registros antigos ficam bloqueados.',
  ]
  mkdirSync(join(home, 'inputs'))
  writeFileSync(join(home, 'inputs', 'rules.md'), lines.join('\n'))
  const managed = { kind: 'rule', component: 'api', revision: 'r2', path: 'inputs/rules.md' }
  writeCatalog(lab, [{ id: 'rules', ...managed }, ...storedSources.slice(1)])
  applyPreview(home, scope, 'catalog.json', present(preview(home, scope, 'catalog.json').token))
  refute(lab, readCollection(home, scope, 'catalog.json'), inflected, 'review-blocked')
  return lab
}

/** Run the expanded search directly, independently of the product entry. */
function expandedSearch({ home, scope }: Lab, task: string, text: string) {
  const options = { continuation: true, definitions: true, reviews: true, terminology: true }
  return taskContext(readCollection(home, scope, 'catalog.json'), task, { text, ...options })
}

const asJson = (value: unknown): unknown => JSON.parse(JSON.stringify(value))

/** Rebuild the full result from received JSON, independently of the production helper. */
function restoreContext(result: unknown) {
  const { transport, ...rest } = record(result)
  assert.deepEqual(transport, { format: 'knowledge-compact', version: 1 })
  assert.equal('context' in rest, false)
  const { organization, product, version, revision, asOf, hits } = rest
  assert.ok(Array.isArray(hits) && hits.length)
  const context = JSON.stringify({ organization, product, version, revision, asOf, hits })
  return { ...rest, context }
}

/** Set or remove a variable in this process and restore it after the test. */
function setVariable(t: TestContext, name: string, value?: string) {
  const previous = process.env[name]
  const assign = (next: string | undefined) => {
    if (next === undefined) delete process.env[name]
    else process.env[name] = next
  }
  t.after(() => assign(previous))
  assign(value)
}

function interrupt(root: string) {
  const { hash } = loadMission(join(root, 'mission.json'))
  mkdirSync(join(root, '.qa'))
  const state = {
    schema: 1,
    id: 'interrupted-1',
    missionHash: hash,
    opened: new Date().toISOString(),
    runs: [{ id: 'run-1', status: 'passed', steps: 2 }],
    events: [{ command: 'run', status: 'ok' }],
    hypotheses: [],
    contextCalls: 0,
  }
  writeFileSync(join(root, '.qa', 'state.json'), JSON.stringify(state))
}

function files({ base }: Lab) {
  return readdirSync(base, { recursive: true, encoding: 'utf8' }).sort()
}

/** Recount the delivered references so the summary is checked against the actual output. */
function delivered({ knowledge }: Reply) {
  const results = knowledge.results ?? []
  const total = (field: 'hits' | 'conflicts' | 'gaps' | 'alerts') =>
    results.reduce((sum, result) => sum + (result[field]?.length ?? 0), 0)
  return {
    requested: results.length,
    attempts: results.length,
    responses: results.length,
    errors: 0,
    empty: results.filter((result) => !result.hits.length).length,
    hits: total('hits'),
    conflicts: total('conflicts'),
    gaps: total('gaps'),
    alerts: total('alerts'),
  }
}

function errorLine(stderr: string) {
  return stderr.split(/\r?\n/).find((line) => line.startsWith('{"error"'))
}

test('usage stays off by default and only the exact value 1 enables it', (t) => {
  const { root } = disputedLab(t)
  const plain = invoke(root, planAndSearch)
  assert.equal(plain.status, 0, plain.stderr)
  assert.doesNotMatch(plain.stdout, /knowledgeUsage/)
  for (const flag of ['', '0', 'true'])
    assert.equal(invoke(root, planAndSearch, flag).stdout, plain.stdout)
  const { knowledgeUsage, ...rest } = reply(root, planAndSearch, '1')
  assert.ok(knowledgeUsage)
  assert.equal(JSON.stringify(rest), plain.stdout.trim())
})

test('a prepared route counts what was delivered without content or new files', (t) => {
  const lab = disputedLab(t)
  const before = files(lab)
  const brief = reply(lab.root, planAndSearch, '1')
  assert.deepEqual(files(lab), before)
  const usage = usageOf(brief)
  const { counts, durationMs, ...labels } = usage
  assert.deepEqual(labels, {
    schema: 1,
    origin: 'automatic',
    manual: 'not-observable',
    measures: 'delivery',
    reading: 'not-observable',
    route: 'prepared',
    outcome: 'consulted',
  })
  assert.deepEqual(counts, delivered(brief))
  assert.equal(counts.responses, 2)
  for (const name of ['hits', 'conflicts', 'gaps', 'alerts'] as const) assert.ok(counts[name], name)
  assert.ok(Number.isSafeInteger(durationMs) && durationMs >= 0)
  const stored = JSON.stringify(usage)
  const { organization, product } = lab.scope
  for (const secret of [organization, product, 'rule-30', 'rules', 'decisions', 'Excluir', 'plano'])
    assert.ok(!stored.includes(secret), secret)
})

test('a resumed route is measured without changing the session', (t) => {
  const lab = disputedLab(t)
  interrupt(lab.root)
  const state = readFileSync(join(lab.root, '.qa', 'state.json'))
  const before = files(lab)
  assert.equal(reply(lab.root, resumeRequest).knowledgeUsage, undefined)
  const resumed = reply(lab.root, resumeRequest, '1')
  const usage = usageOf(resumed)
  assert.equal(resumed.status, 'resume')
  assert.deepEqual([usage.route, usage.outcome], ['resume', 'consulted'])
  assert.deepEqual(usage.counts, delivered(resumed))
  assert.equal(usage.counts.responses, 1)
  assert.ok(usage.counts.hits)
  assert.deepEqual(files(lab), before)
  assert.deepEqual(readFileSync(join(lab.root, '.qa', 'state.json')), state)
})

test('a lookup without matching references is an empty response, not an error', (t) => {
  const lab = operationalLab(t)
  const { claim: _claim, ...unrelated } = rule('other', '')
  ingestKnowledge(lab.home, lab.scope, { items: [{ ...unrelated, text: 'Zebra quartz' }] })
  writeCatalog(lab)
  const { outcome, counts } = usageOf(reply(lab.root, 'procure bugs', '1'))
  assert.equal(outcome, 'consulted')
  assert.deepEqual(
    [counts.attempts, counts.responses, counts.empty, counts.hits, counts.errors],
    [1, 1, 1, 0, 0],
  )
})

test('an absent catalog is a request without an attempt on both routes', (t) => {
  const { root } = operationalLab(t)
  interrupt(root)
  for (const [request, route] of [
    ['procure bugs', 'prepared'],
    [resumeRequest, 'resume'],
  ] as const) {
    const usage = usageOf(reply(root, request, '1'))
    assert.deepEqual([usage.route, usage.outcome], [route, 'not-configured'])
    const { requested, ...others } = usage.counts
    assert.equal(requested, 1)
    assert.ok(Object.values(others).every((count) => count === 0))
  }
})

test('an unreadable catalog is counted on resume and still fails a prepared route', (t) => {
  const lab = disputedLab(t)
  interrupt(lab.root)
  writeFileSync(join(lab.home, 'catalog.json'), '{')
  const { outcome, counts } = usageOf(reply(lab.root, resumeRequest, '1'))
  assert.equal(outcome, 'unavailable')
  assert.deepEqual([counts.attempts, counts.responses, counts.errors], [1, 0, 1])
  const plain = invoke(lab.root, 'procure bugs')
  const measured = invoke(lab.root, 'procure bugs', '1')
  assert.deepEqual([plain.status, measured.status], [1, 1])
  assert.deepEqual([plain.stdout, measured.stdout], ['', ''])
  assert.ok(errorLine(plain.stderr))
  assert.equal(errorLine(measured.stderr), errorLine(plain.stderr))
})

test('reviewers, blind missions and unresolved requests never receive a summary', (t) => {
  const { root } = disputedLab(t)
  const requests = ['revise o achado de ontem', 'revise o achado e veja o impacto', resumeRequest]
  for (const request of requests) {
    const plain = invoke(root, request)
    const measured = invoke(root, request, '1')
    assert.equal(measured.status, 0, measured.stderr)
    assert.equal(measured.stdout, plain.stdout)
    assert.doesNotMatch(measured.stdout, /knowledgeUsage/)
  }
  const isolated = invoke(root, 'procure bugs', '1', { QA_PRODUCT_REGISTRY: undefined })
  assert.deepEqual(JSON.parse(isolated.stdout), { status: 'clarify', reason: 'workspace' })
  const file = join(root, 'mission.json')
  const mission: object = JSON.parse(readFileSync(file, 'utf8'))
  writeFileSync(file, JSON.stringify({ ...mission, blind: true }))
  const blind = invoke(root, 'procure bugs', '1')
  assert.deepEqual([blind.status, blind.stdout], [1, ''])
  assert.match(blind.stderr, /Blind/)
  assert.doesNotMatch(blind.stderr, /knowledgeUsage/)
})

test('the lookup runs once and the clock is read only when usage is enabled', (t) => {
  setVariable(t, 'QA_KNOWLEDGE_USAGE')
  setVariable(t, 'QA_KNOWLEDGE_PILOT')
  const calls = { lookup: 0, clock: 0 }
  const request = { route: 'prepared', requested: 1 } as const
  const lookup = (): KnowledgeLookup => {
    calls.lookup++
    return { status: 'not-configured' }
  }
  const clock = () => 10 + 25 * calls.clock++
  assert.deepEqual(observeLookup(request, lookup, clock), {
    knowledge: { status: 'not-configured' },
  })
  assert.deepEqual(calls, { lookup: 1, clock: 0 })
  process.env.QA_KNOWLEDGE_USAGE = '1'
  assert.equal(observeLookup(request, lookup, clock).knowledgeUsage?.durationMs, 25)
  assert.deepEqual(calls, { lookup: 2, clock: 2 })
})

test('the pilot stays off unless its exact value is set', (t) => {
  const { root } = pilotLab(t)
  const plain = invoke(root, planAndSearch)
  assert.equal(plain.status, 0, plain.stderr)
  assert.doesNotMatch(plain.stdout, /knowledge-compact|"support"|"continuation"/)
  for (const value of ['', '1', 'Expanded', 'compact '])
    assert.equal(
      invoke(root, planAndSearch, undefined, { QA_KNOWLEDGE_PILOT: value }).stdout,
      plain.stdout,
    )
})

test('the expanded pilot applies the four options to both automatic routes', (t) => {
  const lab = pilotLab(t)
  const env = { QA_KNOWLEDGE_PILOT: 'expanded' }
  const text = planAndSearch + ' Excluir somente o registro alvo'
  const expected = ['plan', 'investigate'].map((task) => expandedSearch(lab, task, text))
  for (const { hits } of expected) {
    assert.ok(hits.some((hit) => hit.continuation))
    assert.ok(hits.some((hit) => hit.id === inflected && hit.disputedBy === 1))
    const relations = hits.flatMap((hit) => (hit.support ? [hit.support.relation] : []))
    assert.deepEqual(relations, ['review', 'definition'])
  }
  const prepared = reply(lab.root, planAndSearch, undefined, env)
  assert.deepEqual(prepared.knowledge, { status: 'consulted', results: asJson(expected) })
  assert.equal(prepared.knowledgeUsage, undefined)
  interrupt(lab.root)
  const resumed = reply(lab.root, resumeRequest, undefined, env)
  assert.equal(resumed.status, 'resume')
  assert.deepEqual(resumed.knowledge, {
    status: 'consulted',
    results: asJson([expandedSearch(lab, 'investigate', resumeRequest)]),
  })
})

test('the compact pilot rebuilds the expanded results and keeps the same counts', (t) => {
  const lab = pilotLab(t)
  interrupt(lab.root)
  const before = files(lab)
  for (const request of [planAndSearch, resumeRequest]) {
    const full = reply(lab.root, request, '1', { QA_KNOWLEDGE_PILOT: 'expanded' })
    const compact = reply(lab.root, request, '1', { QA_KNOWLEDGE_PILOT: 'compact' })
    assert.deepEqual(present(compact.knowledge.results).map(restoreContext), full.knowledge.results)
    const { counts } = usageOf(compact)
    assert.deepEqual(counts, usageOf(full).counts)
    assert.deepEqual(counts, delivered(full))
    assert.ok(counts.hits && counts.alerts)
  }
  assert.deepEqual(files(lab), before)
})

test('the pilots still answer without a catalog and keep the behavior of a damaged one', (t) => {
  const lab = operationalLab(t)
  interrupt(lab.root)
  const catalog = join(lab.home, 'catalog.json')
  for (const value of ['expanded', 'compact']) {
    const env = { QA_KNOWLEDGE_PILOT: value }
    rmSync(catalog, { force: true })
    for (const request of ['procure bugs', resumeRequest])
      assert.deepEqual(reply(lab.root, request, undefined, env).knowledge, {
        status: 'not-configured',
      })
    writeFileSync(catalog, '{')
    const resumed = reply(lab.root, resumeRequest, '1', env)
    assert.deepEqual(resumed.knowledge, { status: 'unavailable' })
    assert.equal(usageOf(resumed).counts.errors, 1)
    const prepared = invoke(lab.root, 'procure bugs', undefined, env)
    assert.deepEqual([prepared.status, prepared.stdout], [1, ''])
    assert.ok(errorLine(prepared.stderr))
  }
})

test('the pilots never reach independent reviews or blind missions', (t) => {
  const { root } = pilotLab(t)
  const file = join(root, 'mission.json')
  const mission = readFileSync(file, 'utf8')
  const blind = JSON.stringify({ ...record(JSON.parse(mission)), blind: true })
  for (const value of ['expanded', 'compact']) {
    const env = { QA_KNOWLEDGE_PILOT: value }
    writeFileSync(file, mission)
    const review = reply(root, 'revise o achado de ontem', undefined, env)
    assert.equal(review.status, 'independent-review')
    assert.equal('knowledge' in review, false)
    writeFileSync(file, blind)
    const refused = invoke(root, 'procure bugs', undefined, env)
    assert.deepEqual([refused.status, refused.stdout], [1, ''])
    assert.match(refused.stderr, /Blind/)
  }
})

test('a result that cannot be compacted exactly is delivered in full after one lookup', (t) => {
  const lab = pilotLab(t)
  setVariable(t, 'QA_KNOWLEDGE_USAGE')
  setVariable(t, 'QA_KNOWLEDGE_PILOT', 'compact')
  const exact = expandedSearch(lab, 'plan', planAndSearch + ' registro')
  const changed = { ...exact, usedChars: exact.usedChars + 1 }
  let lookups = 0
  const { knowledge } = observeLookup({ route: 'prepared', requested: 2 }, () => {
    lookups++
    return { status: 'consulted', results: [exact, changed] }
  })
  const [compact, full] = present(knowledge.results)
  assert.equal(lookups, 1)
  assert.deepEqual(restoreContext(compact), exact)
  assert.equal(full, changed)
})
