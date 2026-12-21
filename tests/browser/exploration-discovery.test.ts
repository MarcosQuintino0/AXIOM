import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'

import { read, withRun } from '../../src/core/store.js'
import type { RunState } from '../../src/core/types.js'
import { explore } from '../../src/modules/exploration.js'
import { port, present } from '../support/fixtures.js'

// Constructed illustration of budget competition, not evidence that `maxShrinkRuns: 0` finds more defects in general.
// Two independent synthetic defects: the cart truncates quantities from 10 on, and free shipping excludes exactly 200.

let server: Server
let origin: string
let workspace: string

before(async () => {
  workspace = await mkdtemp(join(tmpdir(), 'qa-exploration-discovery-'))
  server = createServer(async (request, response) => {
    const url = new URL(present(request.url), 'http://localhost')
    response.setHeader('Content-Type', 'application/json')
    if (url.pathname === '/carrinho' && request.method === 'POST') {
      let content = ''
      for await (const chunk of request) content += chunk
      const { sku, quantidade } = JSON.parse(content) as { sku: string; quantidade: number }
      response.end(JSON.stringify({ sku, quantidade: Math.min(quantidade, 9) }))
    } else if (url.pathname === '/frete') {
      const subtotal = Number(url.searchParams.get('subtotal'))
      response.end(JSON.stringify({ subtotal, valor: subtotal > 200 ? 0 : 15 }))
    } else {
      response.writeHead(404).end('{}')
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  origin = `http://127.0.0.1:${port(server)}`
})

after(async () => {
  server.closeAllConnections()
  await new Promise((resolve) => server.close(resolve))
  await rm(workspace, { recursive: true, force: true })
})

const maxRuns = 8

async function arm(name: string, campaign: Record<string, unknown>) {
  const root = await mkdtemp(join(workspace, `${name}-`))
  await writeFile(
    join(root, 'mission.json'),
    JSON.stringify({
      authorized: true,
      environment: 'lab',
      mode: 'explore',
      url: origin,
      prompt: 'Comparar a descoberta funcional da loja sintética',
      budget: { maxRuns, maxSteps: 100 },
    }),
  )
  const result = await withRun(root, 'explore', (ctx) => explore(ctx, campaign))
  const runs = read<RunState>(join(root, '.qa', 'state.json')).runs.length
  return { root, result, runs }
}

interface Decision {
  phase: string
  scenario: string
  outcome: string
  variant?: { indices: number[] }
}
interface Divergence {
  scenario: string
  check: string
  status: string
  run?: string
  replay?: string
  runs: string[]
  minimized?: { run: string; replay: string; removedSteps: number[]; indices: number[] }
}
interface Coverage {
  scenario: string
  control: { outcome: string } | null
}

const phases = (decisions: Decision[], phase: string) =>
  decisions.filter((decision) => decision.phase === phase)

function assertHealthyControls(coverage: Coverage[]) {
  for (const scenario of ['carrinho', 'frete'])
    assert.equal(
      present(coverage.find((entry) => entry.scenario === scenario)?.control).outcome,
      'passed',
    )
}

function assertConfirmed(divergences: Divergence[]) {
  for (const divergence of divergences) {
    assert.equal(divergence.status, 'reproduced')
    assert.ok(divergence.run && divergence.replay && divergence.run !== divergence.replay)
  }
  const symptoms = divergences.map(({ scenario, check }) => `${scenario}/${check}`)
  assert.equal(new Set(symptoms).size, symptoms.length, 'um sintoma não pode aparecer duas vezes')
}

test('the discovery example spends the same quota on samples and confirms a second independent divergence', async () => {
  const example = JSON.parse(
    await readFile(new URL('../../examples/exploration-discovery.json', import.meta.url), 'utf8'),
  ) as Record<string, unknown>
  assert.equal(example.maxShrinkRuns, 0)
  // Same seed, payloads, checks and mission quota; only the reduction limit changes.
  const standard = { ...example }
  delete standard.maxShrinkRuns
  const discovery = await arm('discovery', example)
  const standardArm = await arm('standard', standard)

  for (const { result, runs } of [discovery, standardArm]) {
    // Both arms spend the whole quota and no decision ends in error or interruption.
    assert.equal(runs, maxRuns)
    for (const { outcome } of result.decisions as Decision[])
      assert.ok(['passed', 'failed'].includes(outcome), `decisão com resultado ${outcome}`)
    // Premise of this illustration: with this seed the first shipping sample is the healthy one,
    // so the boundary value competes with reductions for the remaining runs.
    const firstShipping = (result.decisions as Decision[]).find(
      ({ phase, scenario }) => phase === 'case' && scenario === 'frete',
    )
    assert.equal(
      present(firstShipping).outcome,
      'passed',
      'a primeira amostra de frete deixou de ser a saudável; investigue se a premissa de amostragem mudou',
    )
    assertHealthyControls(result.coverage as Coverage[])
  }
  // The reduction limit does not change which values are sampled, only how many fit the quota.
  const samples = (decisions: Decision[], scenario: string) =>
    decisions
      .filter((decision) => decision.phase === 'case' && decision.scenario === scenario)
      .map(({ variant }) => present(variant).indices.join(','))
  for (const scenario of ['carrinho', 'frete']) {
    const [a, b] = [discovery, standardArm].map(({ result }) =>
      samples(result.decisions as Decision[], scenario),
    )
    const [shorter, longer] = present(a).length <= present(b).length ? [a, b] : [b, a]
    assert.deepEqual(shorter, present(longer).slice(0, present(shorter).length))
  }

  // Discovery: no reduction, both independent causes confirmed by replay within the quota.
  const found = discovery.result.divergences as Divergence[]
  assertConfirmed(found)
  assert.deepEqual(found.map(({ scenario, check }) => [scenario, check]).toSorted(), [
    ['carrinho', 'quantidadePreservada'],
    ['frete', 'freteGratis'],
  ])
  assert.ok(found.every(({ minimized }) => minimized === undefined))
  const discoveryDecisions = discovery.result.decisions as Decision[]
  assert.equal(phases(discoveryDecisions, 'shrink').length, 0)
  assert.equal(phases(discoveryDecisions, 'confirm-shrink').length, 0)

  // Default: the same quota buys a shorter confirmed script for the cart, and the shipping cause is
  // not confirmed. Only reproduced divergences count; which tier-3 sample takes a leftover run is a tie.
  const standardDecisions = standardArm.result.decisions as Decision[]
  const confirmed = (standardArm.result.divergences as Divergence[]).filter(
    ({ status }) => status === 'reproduced',
  )
  assertConfirmed(confirmed)
  assert.deepEqual(
    confirmed.map(({ scenario }) => scenario),
    ['carrinho'],
    'o padrão confirmou a segunda causa; investigue se a premissa de amostragem ou a cota mudou',
  )
  const cart = present(confirmed[0])
  const minimized = present(cart.minimized)
  assert.ok(minimized.run !== minimized.replay)
  assert.ok(phases(standardDecisions, 'shrink').length >= 1)

  // Cost of giving up reduction: the discovery script keeps the original, larger evidence.
  type Plan = {
    steps: { action: string; body?: { quantidade?: number }; query?: { subtotal?: number } }[]
  }
  const plan = (root: string, run: string) => read<Plan>(join(root, '.qa', run, 'plan.json'))
  const api = (current: Plan) => present(current.steps.find(({ action }) => action === 'api'))
  const quantity = (current: Plan) => present(api(current).body?.quantidade)
  const snapshot = (current: Plan) => current.steps.some(({ action }) => action === 'snapshot')

  // The shipping cause only fails at exactly 200, so its sample and replay must carry that value.
  const shipping = present(found.find(({ scenario }) => scenario === 'frete'))
  for (const run of [shipping.run, shipping.replay])
    assert.equal(api(plan(discovery.root, present(run))).query?.subtotal, 200)

  const original = plan(standardArm.root, present(cart.run))
  assert.equal(
    quantity(original),
    10,
    'o roteiro original do carrinho mudou; investigue se a premissa de amostragem mudou',
  )
  assert.ok(snapshot(original))
  // The reduced script drops the snapshot, and its replay repeats the same reduced script.
  const [reduced, reducedReplay] = [minimized.run, minimized.replay].map((run) =>
    plan(standardArm.root, run),
  )
  for (const current of [reduced, reducedReplay]) {
    assert.ok(!snapshot(present(current)), 'a redução precisa retirar o snapshot')
    assert.ok(present(current).steps.length < original.steps.length)
  }
  assert.equal(quantity(present(reducedReplay)), quantity(present(reduced)))

  // Both failing cart samples share one divergence; every discovery cart script keeps the snapshot.
  const kept = present(found.find(({ scenario }) => scenario === 'carrinho'))
  const failing = kept.runs.map((run) => plan(discovery.root, run))
  assert.deepEqual(failing.map(quantity).toSorted(), [10, 12])
  for (const current of [...failing, plan(discovery.root, present(kept.replay))])
    assert.ok(snapshot(current), 'sem redução o roteiro do carrinho mantém o snapshot')
  const discoveryPlan = plan(discovery.root, present(kept.run))
  assert.equal(discoveryPlan.steps.length, original.steps.length)
  assert.equal(quantity(discoveryPlan), quantity(original))
})
