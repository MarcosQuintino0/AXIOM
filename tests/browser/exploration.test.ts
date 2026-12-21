import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'

import { read, withRun } from '../../src/core/store.js'
import type { RunState } from '../../src/core/types.js'
import { explore } from '../../src/modules/exploration.js'
import { port, present } from '../support/fixtures.js'

const page = `<!doctype html><title>Search preview</title>
<p id="date"></p><p id="result">empty</p><p id="done"></p>
<button id="old">Old preview</button><button id="new">New preview</button>
<script>
const el = (id) => document.getElementById(id);
el('date').textContent = String(new Date().getDate());
let generation = 0;
async function refresh(kind) {
  const start = performance.now();
  const current = ++generation;
  try {
    const response = await fetch('/preview?kind=' + kind);
    const data = await response.json();
    if (current === generation) el('result').textContent = data.name;
  } catch {
    if (current === generation) el('result').textContent = 'unavailable';
  } finally {
    el('done').textContent = kind + ':' + (performance.now() - start >= 95 ? 'slow' : 'fast');
  }
}
el('old').onclick = () => refresh('old');
el('new').onclick = () => refresh('new');
</script>`

let server: Server
let origin: string
let workspace: string
let requests = 0
let unstable = 0
const quantities: number[] = []
const datasets: { values: number[]; layout: string }[] = []

before(async () => {
  workspace = await mkdtemp(join(tmpdir(), 'qa-functional-exploration-'))
  server = createServer(async (request, response) => {
    requests++
    const url = new URL(present(request.url), 'http://localhost')
    if (url.pathname === '/') {
      response.writeHead(200, { 'Content-Type': 'text/html' }).end(page)
      return
    }
    response.setHeader('Content-Type', 'application/json')
    if (url.pathname === '/quantity') {
      const value = Number(url.searchParams.get('value'))
      const profile = url.searchParams.get('profile')
      const correction =
        profile === 'unstable' ? ++unstable : Number(profile === 'offset' && value >= 3)
      quantities.push(value)
      response.end(JSON.stringify({ value: value + correction }))
    } else if (url.pathname === '/preview') {
      response.end(JSON.stringify({ name: url.searchParams.get('kind') }))
    } else if (url.pathname === '/arrange') {
      let content = ''
      for await (const chunk of request) content += chunk
      const input: unknown = JSON.parse(content)
      assert.ok(input && typeof input === 'object' && 'values' in input && 'layout' in input)
      const { values, layout } = input
      assert.ok(
        Array.isArray(values) &&
          values.every((value: unknown) => typeof value === 'number') &&
          typeof layout === 'string',
      )
      datasets.push({ values, layout })
      response.end(
        JSON.stringify({
          values: layout === 'ascending' ? values.toSorted() : values.toReversed(),
        }),
      )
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

async function mission(name: string, budget = {}) {
  const root = await mkdtemp(join(workspace, `${name}-`))
  await writeFile(
    join(root, 'mission.json'),
    JSON.stringify({
      authorized: true,
      environment: 'lab',
      mode: 'explore',
      url: origin,
      prompt: 'Verificar regras funcionais do exemplo local',
      budget: { maxRuns: 12, maxSteps: 200, ...budget },
    }),
  )
  return root
}

const execute = (root: string, input: Record<string, unknown>) =>
  withRun(root, 'explore', (ctx) => explore(ctx, input))
const param = (name: string, $transform?: string) =>
  $transform ? { $param: name, $transform } : { $param: name }
const ref = (ref: string, ...path: Array<string | number>) => ({ ref, path })
const property = (id: string, actual: unknown, expected: unknown) => ({
  id,
  kind: 'property',
  operator: 'equals',
  actual,
  expected,
})
const scenario = (id: string, body: Record<string, unknown>) => ({
  id,
  title: `Regra de ${id}`,
  expected: 'A observação deve preservar o resultado declarado',
  source: 'Contrato do componente sintético',
  alternative: 'A amostra pode estar fora das condições da propriedade',
  ...body,
})

function quantity(profile: string, body = {}) {
  return scenario('quantity', {
    parameters: { value: [0, 3, 9] },
    control: { value: 0 },
    steps: [
      { action: 'snapshot', removable: true },
      {
        action: 'api',
        url: '/quantity',
        query: { value: param('value'), profile },
        saveAs: 'quote',
      },
    ],
    checks: [property('matches', ref('quote', 'body', 'value'), param('value'))],
    ...body,
  })
}

test('runs a healthy control, replays the same mismatch, prioritizes a linked check and shrinks data and steps', async () => {
  const root = await mission('shrink', { maxRuns: 8 })
  const followup = scenario('followup', {
    when: { scenario: 'quantity', outcome: 'reproduced', check: 'matches' },
    steps: [{ action: 'api', url: '/quantity?value=8', saveAs: 'data' }],
    checks: [property('respect', ref('data', 'body', 'value'), 8)],
  })
  const input = {
    seed: 1,
    maxCases: 2,
    maxShrinkRuns: 4,
    scenarios: [quantity('offset'), followup],
  }
  const result = await execute(root, input)
  assert.deepEqual(
    result.decisions.map(({ phase, scenario }: { phase: string; scenario: string }) => [
      phase,
      scenario,
    ]),
    [
      ['control', 'quantity'],
      ['case', 'quantity'],
      ['replay', 'quantity'],
      ['case', 'followup'],
      ['shrink', 'quantity'],
      ['confirm-shrink', 'quantity'],
      ['shrink', 'quantity'],
      ['confirm-shrink', 'quantity'],
    ],
  )
  assert.equal(present(result.coverage[0]?.control).outcome, 'passed')
  assert.equal(present(result.coverage[1]?.gate).run, 'E3')
  assert.equal(present(result.decisions[3]).evidence, 'E3')
  assert.equal(present(present(result.decisions[3]).alternatives[0]).phase, 'shrink')
  assert.equal(result.divergences.length, 1)
  const [finding] = result.divergences
  assert.deepEqual(
    [present(finding).status, present(finding).run, present(finding).replay],
    ['reproduced', 'E2', 'E3'],
  )
  assert.deepEqual(present(finding).minimized, {
    run: 'E7',
    replay: 'E8',
    removedSteps: [1],
    indices: [1],
  })
  const minimized = read<{ steps: { action: string; query?: { value: number } }[] }>(
    join(root, '.qa', present(finding?.minimized?.run), 'plan.json'),
  )
  assert.deepEqual(
    minimized.steps.map((step) => step.action),
    ['api', 'assert'],
  )
  assert.equal(present(minimized.steps[0]?.query).value, 3)
  const stored = read<RunState>(join(root, '.qa', 'state.json'))
  assert.equal(stored.runs[7]?.replayOf, 'E7')
  assert.equal(stored.exploration?.reproduced, 1)
  const file = join(root, '.qa', 'exploration.json')
  const ledger = read<{ campaigns: { attempts: Record<string, unknown>[] }[] }>(file)
  assert.equal(ledger.campaigns.length, 1)
  const last = present(ledger.campaigns[0]?.attempts.at(-1))
  last.outcome = 'pending'
  for (const field of ['run', 'failure', 'passed']) delete last[field]
  await writeFile(file, JSON.stringify(ledger))
  const resumed = await execute(root, input)
  assert.deepEqual(resumed.decisions, JSON.parse(JSON.stringify(result.decisions)))
  assert.equal(read<RunState>(join(root, '.qa', 'state.json')).runs.length, 8)
})

test('removes a dispensable step when smaller values no longer fit the remaining steps', async () => {
  // Control, case and replay spend 9 of 14 steps: smaller values need 6, one less step needs 4.
  const root = await mission('fallback', { maxRuns: 8, maxSteps: 14 })
  const input = { seed: 1, maxCases: 1, maxShrinkRuns: 4, scenarios: [quantity('offset')] }
  const result = await execute(root, input)
  assert.deepEqual(
    result.decisions.map(({ phase }: { phase: string }) => phase),
    ['control', 'case', 'replay', 'shrink', 'confirm-shrink'],
  )
  const shrink = present(result.decisions[3])
  assert.equal(shrink.evidence, 'E3')
  assert.deepEqual(
    shrink.alternatives.map(({ phase, deferred }: { phase: string; deferred: string }) => [
      phase,
      deferred,
    ]),
    [['shrink', 'Orçamento insuficiente para esta execução']],
  )
  const [finding] = result.divergences
  assert.deepEqual(present(finding).minimized, {
    run: 'E4',
    replay: 'E5',
    removedSteps: [1],
    indices: present(present(result.decisions[1]).variant).indices,
  })
  const minimized = read<{ steps: { action: string }[] }>(join(root, '.qa', 'E4', 'plan.json'))
  assert.deepEqual(
    minimized.steps.map((step) => step.action),
    ['api', 'assert'],
  )
  assert.equal(result.stop, 'budget')
  const resumed = await execute(root, input)
  assert.deepEqual(resumed.decisions, JSON.parse(JSON.stringify(result.decisions)))
  assert.equal(read<RunState>(join(root, '.qa', 'state.json')).runs.length, 5)
})

test('generates unique seeded Cartesian combinations and compares separately observed permutations', async () => {
  const data = scenario('arrangement', {
    parameters: {
      values: [
        [2, 1],
        [20, 1],
        [8, 2, 8],
      ],
      layout: ['ascending', 'reversed'],
    },
    steps: [param('values'), param('values', 'reverse')].map((values, i) => ({
      action: 'api',
      method: 'POST',
      url: '/arrange',
      body: { values, layout: param('layout') },
      saveAs: i ? 'permutation' : 'original',
    })),
    checks: [
      {
        id: 'preserved',
        kind: 'metamorphic',
        operator: 'sameMultiset',
        actual: ref('original', 'body', 'values'),
        expected: ref('permutation', 'body', 'values'),
      },
    ],
  })
  const results = []
  const start = datasets.length
  for (const name of ['permutations', 'repeat-seed']) {
    results.push(
      await execute(await mission(name), { seed: 'arrays', maxCases: 4, scenarios: [data] }),
    )
  }
  const first = present(results[0])
  const second = present(results[1])
  const order = (result: Awaited<ReturnType<typeof execute>>) =>
    result.decisions.map(({ parameters }: { parameters: Record<string, unknown> }) => parameters)
  assert.deepEqual(order(first), order(second))
  assert.equal(
    new Set(order(first).map((sample: Record<string, unknown>) => JSON.stringify(sample))).size,
    4,
  )
  assert.deepEqual(first.divergences, [])
  assert.deepEqual(present(first.coverage[0]).checks, [
    { id: 'preserved', kind: 'metamorphic', passed: 4, failed: 0 },
  ])
  assert.equal(present(first.coverage[0]).possible, 6)
  assert.equal(first.stop, 'case-limit')
  const sent = datasets.slice(start)
  assert.equal(sent.length, 16)
  for (let index = 0; index < sent.length; index += 2) {
    assert.deepEqual(present(sent[index]).values.toReversed(), present(sent[index + 1]).values)
  }
})

test('exercises an out-of-order response, a fixed date, an aborted request and latency recovery', async () => {
  const click = (id: string) => ({ action: 'click', target: `#${id}` })
  const waitText = (text: string) => ({ action: 'wait', target: { text } })
  const observe = (selector: string, saveAs: string) => ({
    action: 'text',
    target: `#${selector}`,
    saveAs,
  })
  const journey = scenario('preview', {
    steps: [
      {
        action: 'session',
        name: 'primary',
        timezoneId: 'America/Sao_Paulo',
        time: '2025-01-01T02:00:00Z',
      },
      observe('date', 'dateShown'),
      { action: 'network', rule: 'old', url: '/preview?kind=old', effect: 'hold' },
      click('old'),
      { action: 'networkWait', rule: 'old', state: 'holding', saveAs: 'held' },
      click('new'),
      waitText('new'),
      { action: 'networkRelease', rule: 'old' },
      { action: 'networkWait', rule: 'old', saveAs: 'released' },
      { action: 'wait', target: { text: 'old:', exact: false } },
      observe('result', 'afterRace'),
      { action: 'network', rule: 'error', url: '/preview?kind=new', effect: 'abort' },
      click('new'),
      { action: 'networkWait', rule: 'error' },
      waitText('unavailable'),
      observe('result', 'afterError'),
      { action: 'network', rule: 'delay', url: '/preview?kind=new', effect: 'delay', ms: 130 },
      click('new'),
      { action: 'networkWait', rule: 'delay' },
      waitText('new:slow'),
      observe('result', 'afterRetry'),
    ],
    checks: [
      property('dateChanged', ref('dateShown'), '31'),
      property('latestWins', ref('afterRace'), 'new'),
      property('showsError', ref('afterError'), 'unavailable'),
      property('retryWorks', ref('afterRetry'), 'new'),
    ],
  })
  const root = await mission('recover')
  const result = await execute(root, { scenarios: [journey] })
  assert.equal(present(result.decisions[0]).outcome, 'passed', present(result.decisions[0]).error)
  assert.deepEqual(result.divergences, [])
  const observed = read<{ observations: { saveAs?: string; value: { state: string } }[] }>(
    join(root, '.qa', present(result.decisions[0]?.run), 'result.json'),
  ).observations
  assert.equal(present(observed.find(({ saveAs }) => saveAs === 'held')).value.state, 'holding')
  assert.equal(
    present(observed.find(({ saveAs }) => saveAs === 'released')).value.state,
    'completed',
  )
})

test('separates healthy behavior, a bad control and a mismatch that cannot be replayed exactly', async () => {
  const start = quantities.length
  const control = quantity('offset', { id: 'invalid-control', control: { value: 3 } })
  const healthy = quantity('intact', { id: 'healthy' })
  const unstableScenario = quantity('unstable', {
    id: 'unstable',
    parameters: { value: [2] },
    control: undefined,
  })
  const result = await execute(await mission('controls'), {
    maxCases: 3,
    scenarios: [control, healthy, unstableScenario],
  })
  assert.equal(
    present(
      result.coverage.find(({ scenario }: { scenario: string }) => scenario === 'invalid-control')
        ?.control,
    ).outcome,
    'failed',
  )
  assert.equal(
    result.decisions.filter(({ scenario }: { scenario: string }) => scenario === 'invalid-control')
      .length,
    1,
  )
  assert.ok(
    result.decisions.some(
      ({ scenario, phase, outcome }: { scenario: string; phase: string; outcome: string }) =>
        scenario === 'healthy' && phase === 'case' && outcome === 'passed',
    ),
  )
  assert.equal(result.divergences.length, 1)
  assert.equal(present(result.divergences[0]).scenario, 'unstable')
  assert.equal(present(result.divergences[0]).status, 'unconfirmed')
  assert.equal(present(result.divergences[0]).minimized, undefined)
  assert.equal(quantities.slice(start).filter((value) => value === 2).length, 2)
})

test('keeps unfinished network intervention and a failed prerequisite out of product findings', async () => {
  const notCompleted = scenario('unfinished', {
    steps: [{ action: 'network', rule: 'missing', url: '/preview?kind=new', effect: 'hold' }],
    checks: [property('result', { target: '#result' }, 'new')],
  })
  const prerequisite = scenario('setup', {
    steps: [
      { action: 'assert', operator: 'equals', actual: { target: '#result' }, expected: 'prepared' },
    ],
    checks: [property('result', { target: '#result' }, 'new')],
  })
  const result = await execute(await mission('technical'), {
    scenarios: [notCompleted, prerequisite],
  })
  assert.equal(present(result.decisions[0]).outcome, 'error')
  assert.match(present(result.decisions[0]?.error), /did not complete/)
  assert.equal(present(result.decisions[1]).outcome, 'error')
  assert.match(present(result.decisions[1]?.error), /Pré-condição/)
  assert.deepEqual(result.divergences, [])
})

test('rejects out-of-origin values, unsupported operations and assertions without product evidence before opening a session', async () => {
  const root = await mission('scope')
  const start = requests
  const outside = quantity('intact', {
    parameters: { value: [0], endpoint: ['/quantity', 'http://127.0.0.1:1'] },
    control: undefined,
    steps: [{ action: 'api', url: param('endpoint'), saveAs: 'quote' }],
  })
  await assert.rejects(
    execute(root, { scenarios: [quantity('intact'), outside] }),
    /URL fora da origem/,
  )
  const arbitrary = quantity('intact', { steps: [{ action: 'evaluate', code: '1 + 1' }] })
  await assert.rejects(execute(root, { scenarios: [arbitrary] }), /Ação declarativa desconhecida/)
  const constant = quantity('intact', { checks: [property('constant', 'left', 'right')] })
  await assert.rejects(execute(root, { scenarios: [constant] }), /precisa observar o produto/)
  assert.equal(requests, start)
  assert.deepEqual(read<RunState>(join(root, '.qa', 'state.json')).runs, [])
})
