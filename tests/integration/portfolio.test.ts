import { field, present, runFixture } from '../support/fixtures.js'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { digest } from '../../src/core/store.js'
import {
  declareOperations,
  portfolio,
  validateOperationLinks,
} from '../../src/modules/portfolio.js'
import { expandSamples } from '../../src/modules/samples.js'
import type {
  ExperimentError,
  ExperimentPlan,
  ExperimentStep,
  Observation,
} from '../../src/modules/planning-types.js'
import type { RunContext } from '../../src/core/types.js'

const left = { runs: 10, steps: 20, seconds: 60, tokens: null, stop: false, usage: null }
const observe = <T extends object>(step: number, action: string, fields?: T) => ({
  step,
  action,
  ...fields,
})
const api = (saveAs: string, url = '/rate') => ({ action: 'api', url, saveAs })
const assertion = (ref: string, expected: number | { ref: string; path: string[] } = 7) => ({
  action: 'assert',
  operator: 'equals',
  actual: { ref, path: ['body', 'rate'] },
  expected,
})
const response = (step: number, saveAs: string, rate = 7) =>
  observe(step, 'api', { saveAs, value: { status: 200, body: { rate } } })
const verdict = (actual: number | boolean, expected: number | boolean) => ({
  actual,
  expected,
  operator: 'equals',
})

test('a calculation that returns only the same operand could still be copying the input', (t) => {
  const ctx = fixture(t, ['Calcular'])
  function send(
    x: number,
    y: number,
    value: number,
    session = 'primary',
    before: ExperimentStep[] = [],
  ) {
    const a = before.length + 1
    seal(
      ctx,
      {
        operations: [{ name: 'Calcular', steps: [a] }],
        steps: [
          ...before,
          { ...api('v'), body: { privado: x, opcoes: [y] }, method: 'POST' },
          assertion('v', value),
        ],
      },
      {
        status: 'passed',
        observations: [
          { ...response(a, 'v', value), session },
          observe(a + 1, 'assert', { value: verdict(value, value) }),
        ],
      },
    )
  }
  send(222, 0, 222)
  send(222, 0, 222)
  assert.equal(present(portfolio(ctx, left)).challenge, undefined)
  send(333, 0, 333, 'secondary')
  send(333, 0, 333, 'primary', [{ action: 'api', method: 'PATCH', url: '/change' }])
  assert.equal(present(portfolio(ctx, left)).challenge, undefined)
  send(444, 0, 444)
  const challenge = present(portfolio(ctx, left)?.challenge)
  assert.equal(challenge.kind, 'copy')
  assert.deepEqual(challenge.examples, [
    { run: 'E1', step: 1 },
    { run: 'E5', step: 1 },
  ])
  assert.doesNotMatch(JSON.stringify(challenge), /privado|opcoes|222|444/)
  assert.equal(present(portfolio(ctx, { ...left, runs: 1 })).challenge, undefined)
  assert.equal(
    present(portfolio({ ...ctx, mission: { ...ctx.mission, mode: 'ticket' } }, left)).challenge,
    undefined,
  )
  send(444, 1, 445)
  assert.equal(present(portfolio(ctx, left)).challenge, undefined)
})

test('equal results challenge a constant only when the inputs actually changed', (t) => {
  const ctx = fixture(t, ['Total'])
  const send = (body: object, value: number) =>
    seal(
      ctx,
      {
        operations: [{ name: 'Total', steps: [1] }],
        steps: [{ ...api('v'), body }, assertion('v', value)],
      },
      {
        status: 'passed',
        observations: [
          response(1, 'v', value),
          observe(2, 'assert', { value: verdict(value, value) }),
        ],
      },
    )
  send({ a: 1, b: 4 }, 5)
  send({ b: 4, a: 1 }, 5)
  assert.equal(present(portfolio(ctx, left)).challenge, undefined)
  send({ a: 2, b: 3 }, 5)
  assert.equal(present(portfolio(ctx, left)).challenge?.kind, 'constant')
  send({ a: 2, b: 4 }, 6)
  assert.equal(present(portfolio(ctx, left)).challenge, undefined)
})

test('identifies a missing combination of two observed variations without exposing the request', (t) => {
  const ctx = fixture(t, ['Preço'])
  function send(valor: number, cupom: string, options: { url?: string; failed?: boolean } = {}) {
    const body = { itens: [valor], opcoes: { cupom } }
    const request = { ...api('r'), method: 'POST', body, url: options.url ?? '/rate' }
    seal(
      ctx,
      { operations: [{ name: 'Preço', steps: [1] }], steps: [request, assertion('r')] },
      {
        status: options.failed ? 'failed' : 'passed',
        observations: [
          response(1, 'r', options.failed ? 6 : 7),
          ...(options.failed ? [] : [observe(2, 'assert', { value: verdict(7, 7) })]),
        ],
        ...(options.failed ? { error: observe(2, 'assert', verdict(6, 7)) } : {}),
      },
    )
  }
  send(1, 'privado')
  send(2, 'privado')
  send(1, 'especial', { url: '/other' })
  assert.equal(present(portfolio(ctx, left)).interaction, undefined)
  send(1, 'especial')
  const result = portfolio(ctx, left)
  assert.deepEqual(present(result?.interaction).base, { run: 'E1', step: 1 })
  assert.deepEqual(present(result?.interaction).variants, [
    { run: 'E2', step: 1 },
    { run: 'E4', step: 1 },
  ])
  assert.doesNotMatch(JSON.stringify(result), /privado|especial|cupom|opcoes/)
  assert.equal(present(portfolio(ctx, { ...left, runs: 1 })).interaction, undefined)
  assert.equal(
    present(portfolio({ ...ctx, mission: { ...ctx.mission, mode: 'ticket' } }, left)).interaction,
    undefined,
  )
  send(2, 'especial', { failed: true })
  assert.equal(present(portfolio(ctx, left)).interaction, undefined)
})

test('distinguishes exercised shapes without exposing the body or counting repeats, key order or unreached comparisons', (t) => {
  const ctx = fixture(t, ['Entrega'])
  const send = (body: object, resolveRefs = false) =>
    seal(
      ctx,
      {
        operations: [{ name: 'Entrega', steps: [1] }],
        steps: [{ ...api('r'), body, resolveRefs }, assertion('r')],
      },
      {
        status: 'passed',
        observations: [response(1, 'r'), observe(2, 'assert', { value: verdict(7, 7) })],
      },
    )
  send({ local: 'privado', volume: [2] })
  send({ volume: [3], local: 'outro' })
  send({ peso: 0 }, true)
  const state = portfolio(ctx, left)
  assert.equal(present(present(state).operations[0]).bodyShapes, 1)
  assert.equal(field(present(state).next[0], 'bodyShapes'), 1)
  assert.doesNotMatch(JSON.stringify(state), /privado|volume|local/)
  assert.deepEqual(present(portfolio(ctx, { ...left, runs: 1, steps: 4 })).next, [])
  send({ volume: [2] })
  assert.equal(present(present(portfolio(ctx, left)).operations[0]).bodyShapes, 2)
  assert.deepEqual(present(portfolio(ctx, left)).next, [])
})

test('a response-to-response comparison verifies both structures once, even for the same operation', (t) => {
  const ctx = fixture(t, ['Entrega'])
  const steps = [
    { ...api('a'), body: { q: 1 } },
    { ...api('b'), body: { q: null } },
    assertion('b', { ref: 'a', path: ['body', 'rate'] }),
  ]
  seal(
    ctx,
    { steps, operations: [{ name: 'Entrega', steps: [1, 2] }] },
    {
      status: 'passed',
      observations: [
        response(1, 'a'),
        response(2, 'b'),
        observe(3, 'assert', { value: verdict(7, 7) }),
      ],
    },
  )
  const [op] = present(portfolio(ctx, left)).operations
  assert.equal(present(op).bodyShapes, 2)
  assert.equal(present(op).checks, 1)
})

function fixture(t: TestContext, catalog: string[]) {
  const ctx = runFixture({ dir: mkdtempSync(join(tmpdir(), 'qa-portfolio-')) })
  t.after(() => rmSync(ctx.dir, { recursive: true, force: true }))
  declareOperations(ctx, catalog)
  return ctx
}

function seal(
  ctx: RunContext,
  plan: ExperimentPlan,
  result: {
    status: string
    observations: Observation[]
    error?: ExperimentError
    counted?: boolean
    unsettledNetwork?: object[]
  },
  overrides: { counted?: boolean } = {},
) {
  const run: {
    id: string
    status: string
    steps: number
    counted?: boolean
    planHash?: string
    resultHash?: string
  } = {
    id: 'E' + (ctx.state.runs.length + 1),
    status: result.status,
    steps: plan.steps.length,
    ...overrides,
  }
  const folder = join(ctx.dir, run.id)
  mkdirSync(folder)
  for (const [key, data] of [
    ['plan', plan],
    ['result', result],
  ] as const) {
    const text = JSON.stringify(data)
    writeFileSync(join(folder, key + '.json'), text)
    run[`${key}Hash`] = digest(text)
  }
  ctx.state.runs.push(run)
  return run.id
}

test('merges a multilingual catalog while honoring initial priority, area diversity and budget', () => {
  const ctx = runFixture({})
  assert.equal(portfolio(ctx, left), undefined)
  declareOperations(ctx, [
    { name: 'Évaluer le prix', area: 'Tarification', priority: 'high' },
    { name: 'Estimer le coût', area: 'Tarification', priority: 'high' },
    { name: '注文を確認', area: '注文' },
  ])
  declareOperations(ctx, ['ÉVALUER   LE PRIX'])
  assert.equal(present(portfolio(ctx, left)).unprobed, 3)
  const { next } = present(portfolio(ctx, { ...left, runs: 2, steps: 8 }))
  assert.deepEqual(
    next.map((x: { name: string }) => x.name),
    ['Évaluer le prix', '注文を確認'],
  )
  assert.equal(present(portfolio(ctx, { ...left, runs: 9, steps: 2 })).next.length, 1)
  assert.equal(present(portfolio(ctx, { ...left, stop: true })).next.length, 0)
  assert.throws(() => declareOperations(ctx, [{ name: 'Inválida', expected: 7 }]), /nome/)
  assert.throws(
    () => declareOperations(ctx, [{ name: 'Inválida', priority: 'urgent' }]),
    /inválida/,
  )
})

test('counts only reached assertions with recorded values and attributes each source to its operation', (t) => {
  const ctx = fixture(t, ['Preço', 'Transporte', 'Cadastro', 'Projeção'])
  const steps = [
    api('price'),
    api('delivery'),
    api('signup'),
    api('forecast'),
    assertion('price'),
    assertion('delivery'),
    assertion('signup'),
    assertion('forecast'),
  ]
  const operations = ['Preço', 'Transporte', 'Cadastro', 'Projeção'].map((name, index) => ({
    name,
    steps: [index + 1],
  }))
  seal(
    ctx,
    { steps, operations },
    {
      status: 'failed',
      observations: [
        response(1, 'price'),
        response(2, 'delivery'),
        response(3, 'signup'),
        response(4, 'forecast'),
        observe(5, 'assert', { value: verdict(7, 7) }),
        observe(6, 'assert', { value: verdict(8, 7) }),
      ],
      error: observe(7, 'assert', verdict(8, 7)),
    },
  )
  const result = portfolio(ctx, left)
  assert.equal(present(result).verified, 1)
  assert.equal(present(result).probed, 3)
  assert.deepEqual(present(present(result).operations[0]).check, {
    run: 'E1',
    step: 5,
    source: 1,
    outcome: 'passed',
  })
  assert.equal(present(present(result).operations[2]).check, undefined)
  seal(
    ctx,
    {
      steps: [api('forecast'), assertion('forecast')],
      operations: [{ name: 'Projeção', steps: [1] }],
    },
    {
      status: 'failed',
      observations: [response(1, 'forecast', 6)],
      error: observe(2, 'assert', verdict(6, 7)),
    },
  )
  assert.equal(present(present(portfolio(ctx, left)).operations[3]?.check).outcome, 'failed')
})

test('run.samples attributes observed requests and ignores checks that never ran', (t) => {
  const ctx = fixture(t, ['Calcular taxa'])
  const plan = expandSamples({
    operations: ['Calcular taxa'],
    samples: {
      url: '/rate',
      path: ['body', 'rate'],
      sideEffectFree: true,
      cases: [
        { body: { volume: 1 }, expected: 7 },
        { body: { volume: 2 }, expected: 14 },
      ],
    },
  })
  assert.ok('steps' in plan)
  assert.deepEqual(present(validateOperationLinks(ctx, plan)[0]).steps, [1, 2])
  assert.throws(
    () => validateOperationLinks(ctx, { ...plan, steps: [api('sample1'), ...plan.steps.slice(1)] }),
    /run\.samples/,
  )
  seal(ctx, plan, {
    status: 'failed',
    observations: [response(1, 'sample1', 6), response(2, 'sample2', 14)],
    error: observe(3, 'assert', verdict(6, 7)),
  })
  const operation = present(present(portfolio(ctx, left)).operations[0])
  assert.equal(operation.probes, 2)
  assert.equal(operation.bodyShapes, 1)
  assert.equal(operation.checks, 1)
  assert.deepEqual(operation.check, { run: 'E1', step: 3, source: 1, outcome: 'failed' })
})

test('a success status only probes and an expected rejection can verify behavior', (t) => {
  const ctx = fixture(t, ['Calcular', 'Validar'])
  const assertStatus = (ref: string, expected: number) => ({
    ...assertion(ref, expected),
    actual: { ref, path: ['status'] },
  })
  seal(
    ctx,
    {
      steps: [
        api('variant1'),
        api('variant2'),
        assertStatus('variant1', 200),
        assertStatus('variant2', 422),
      ],
      operations: [
        { name: 'Calcular', steps: [1] },
        { name: 'Validar', steps: [2] },
      ],
    },
    {
      status: 'passed',
      observations: [
        response(1, 'variant1'),
        observe(2, 'api', { saveAs: 'variant2', value: { status: 422 } }),
        observe(3, 'assert', { value: verdict(200, 200) }),
        observe(4, 'assert', { value: verdict(422, 422) }),
      ],
    },
  )
  assert.deepEqual(
    present(portfolio(ctx, left)).operations.map((operation) => operation.status),
    ['probed', 'verified'],
  )
})

test('ignores execution errors, uncounted outcomes and links based on assertions or literals', (t) => {
  const ctx = fixture(t, ['Calcular taxa'])
  const steps = [api('price'), assertion('price')]
  const plan = { steps, operations: [{ name: 'Calcular taxa', steps: [1] }] }
  const observations = [response(1, 'price'), observe(2, 'assert', { value: verdict(7, 7) })]
  seal(ctx, plan, { status: 'error', observations })
  seal(ctx, plan, { status: 'passed', observations, counted: false })
  seal(ctx, plan, { status: 'passed', observations, unsettledNetwork: [{}] })
  seal(ctx, { ...plan, counted: false }, { status: 'passed', observations })
  seal(ctx, plan, { status: 'passed', observations }, { counted: false })
  assert.equal(present(portfolio(ctx, left)).unprobed, 1)
  assert.throws(
    () =>
      validateOperationLinks(ctx, { ...plan, operations: [{ name: 'Calcular taxa', steps: [2] }] }),
    /passos/,
  )
  assert.throws(
    () =>
      validateOperationLinks(ctx, {
        ...plan,
        operations: [{ name: 'Calcular taxa', steps: [1, 1] }],
      }),
    /cada passo/,
  )
  seal(
    ctx,
    {
      ...plan,
      steps: [present(steps[0]), { action: 'assert', actual: 7, operator: 'equals', expected: 7 }],
    },
    { status: 'passed', observations },
  )
  assert.equal(present(portfolio(ctx, left)).probed, 1)
  assert.equal(present(portfolio(ctx, left)).verified, 0)
})

test('a UI assertion requires a recorded interaction on the same locator and session', (t) => {
  const ctx = fixture(t, ['Arquivar'])
  const target = { role: 'button', name: 'Arquivar' }
  const plan = {
    operations: [{ name: 'Arquivar', steps: [1] }],
    steps: [
      { action: 'click', target },
      {
        action: 'assert',
        actual: { target, property: 'disabled' },
        operator: 'equals',
        expected: true,
      },
    ],
  }
  const action = observe(1, 'click')
  const value = verdict(true, true)
  seal(ctx, plan, {
    status: 'passed',
    observations: [action, observe(2, 'assert', { session: 'secondary', value })],
  })
  assert.equal(present(portfolio(ctx, left)).probed, 1)
  seal(ctx, plan, {
    status: 'passed',
    observations: [action, observe(2, 'assert', { session: 'primary', value })],
  })
  assert.equal(present(portfolio(ctx, left)).verified, 1)
  writeFileSync(join(ctx.dir, 'E2', 'result.json'), '{}')
  assert.throws(() => portfolio(ctx, left), /Evidência alterada: E2/)
})
