import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { read, save, withRun } from '../../src/core/store.js'
import type { RunContext } from '../../src/core/types.js'
import { close, experiment } from '../../src/modules/investigation.js'
import { plan, schedule } from '../../src/modules/planning.js'
import { html } from '../../src/modules/report.js'
import { expandSamples } from '../../src/modules/samples.js'
import { runExperiment } from '../../src/tools/browser.js'
import { field, port, present } from '../support/fixtures.js'

const relations = {
  sideEffectFree: true,
  url: '/convert',
  path: ['body', 'quantity'],
  control: { body: { meters: 2 }, expected: 2 },
  variants: [
    { body: { centimeters: 200 }, operator: 'equals' },
    { body: { meters: 3 }, operator: 'greaterThan' },
  ],
}
test('the comparison anchors the first output and verifies each transformation before the next one', () => {
  const { steps } = expandSamples({ relations })
  assert.equal(steps.length, 9)
  assert.equal(present(steps[2]).expected, 2)
  assert.deepEqual(present(steps[5]).expected, { ref: 'variant1', path: relations.path })
  assert.equal(present(steps[8]).operator, 'greaterThan')
  for (const invalid of [
    { sideEffectFree: false },
    { path: ['status'] },
    { url: '//outside' },
    { control: { body: { x: 1 } } },
    { variants: [{ body: relations.control.body, operator: 'equals' }] },
    { variants: [{ body: { x: 2 }, operator: 'unknown' }] },
    { variants: [] },
  ])
    assert.throws(() => expandSamples({ relations: { ...relations, ...invalid } }))
  assert.throws(() => expandSamples({ steps: [], relations }))
  assert.throws(() => expandSamples({ samples: {}, relations }))
})

test('accepts an independent expectation and compiles scaling and offsets from the exact control', () => {
  const variants = [
    { body: { meters: 4 }, transform: { scale: 2 } },
    { body: { meters: 1.5 }, transform: { offset: -0.5 } },
    { body: { meters: 7 }, transform: { scale: 3, offset: 1 } },
    { body: { meters: 0 }, expected: 0 },
    { body: { missing: true }, expected: null },
  ]
  const { steps } = expandSamples({ relations: { ...relations, variants } })
  assert.equal(steps.length, 18)
  assert.deepEqual(
    steps.filter((step) => step.action === 'api').map((step) => step.body),
    [relations.control.body, ...variants.map((row) => row.body)],
  )
  assert.deepEqual(
    steps.filter((_, index) => index % 3 === 2).map((step) => step.expected),
    [2, 4, 1.5, 7, 0, null],
  )
  assert.deepEqual(steps[5], {
    action: 'assert',
    actual: { ref: 'variant2', path: relations.path },
    operator: 'equals',
    expected: 4,
    transform: { control: { ref: 'variant1', path: relations.path }, scale: 2, offset: 0 },
  })
  assert.deepEqual(present(steps[8]).transform, {
    control: { ref: 'variant1', path: relations.path },
    scale: 1,
    offset: -0.5,
  })
  assert.ok(!Object.hasOwn(present(steps[14]), 'transform'))
  assert.deepEqual(JSON.parse(JSON.stringify(steps)), steps)
})

test('rejects ambiguous oracles, disguised references and nonnumeric transformations', () => {
  const body = { meters: 6 }
  const invalid = [
    {},
    { operator: 'equals', expected: 6 },
    { expected: 6, transform: { scale: 3 } },
    { expected: { ref: 'variant1' } },
    { expected: undefined },
    { expected: [Infinity] },
    { transform: {} },
    { transform: { tolerance: 1 } },
    { transform: { scale: '3' } },
    { transform: { offset: null } },
    { transform: { scale: Infinity } },
    { transform: { scale: Number.MAX_VALUE } },
  ]
  for (const row of invalid) {
    assert.throws(() =>
      expandSamples({ relations: { ...relations, variants: [{ body, ...row }] } }),
    )
  }
  assert.throws(
    () =>
      expandSamples({
        relations: {
          ...relations,
          control: { ...relations.control, expected: '2' },
          variants: [{ body, transform: { scale: 3 } }],
        },
      }),
    /transform/i,
  )
})

test('a mismatched relation stops early, preserves evidence, measures the operation and can be repeated', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'qa-rel-'))
  const requests: unknown[] = []
  const server = createServer(async (req, res) => {
    if (req.method === 'GET') {
      res.end('ok')
      return
    }
    let raw = ''
    for await (const part of req) raw += part
    const input = JSON.parse(raw)
    requests.push(input)
    res
      .writeHead(200, { 'Content-Type': 'application/json' })
      .end(JSON.stringify({ quantity: input.meters ?? 20 }))
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.close()
    rmSync(root, { recursive: true, force: true })
  })
  save(join(root, 'mission.json'), {
    prompt: 'Conferir medidas',
    mode: 'explore',
    environment: 'lab',
    authorized: true,
    url: 'http://127.0.0.1:' + port(server),
    budget: { maxRuns: 2, maxSteps: 18 },
  })
  const run = <T>(fn: (ctx: RunContext) => T | Promise<T>) => withRun(root, 'trial', fn)
  const operation = 'Converter <distância>'
  await run((ctx) =>
    plan(ctx, {
      auto: false,
      risks: [{ title: 'Medida', reason: 'Total incorreto' }],
      operations: [operation, 'Exportar'],
    }),
  )
  const input = {
    hypothesis: 'Conversões equivalentes',
    expected: '2 m',
    alternative: 'Preço arredondado',
    source: 'Contrato',
    risks: ['R1'],
    operations: [{ name: operation, steps: [1, 4, 7] }],
    relations,
  }
  for (const trial of [input, { replay: 'E1' }]) {
    const result = await run((ctx) => experiment(ctx, trial, runExperiment))
    assert.equal(result.status, 'failed', JSON.stringify(field(result, 'error')))
    assert.equal(field(field(result, 'error'), 'step'), 6)
    assert.equal(field(field(result, 'error'), 'expected'), 2)
    assert.equal(field(field(result, 'error'), 'actual'), 20)
  }
  assert.equal(requests.length, 4)
  const summary = await run(schedule)
  assert.equal(present(summary.portfolio).verified, 1)
  assert.equal(present(summary.portfolio).unprobed, 1)
  assert.deepEqual(present(summary.portfolio).next, [])
  const report = await run((ctx) =>
    close(ctx, { summary: 'Comparação de medidas', findings: [], limitations: [], discarded: [] }),
  )
  assert.equal(present(present(report.portfolio).operations[0]?.check).step, 6)
  assert.ok(!html(report).includes('<distância>'))
})

test('the exact numeric expectation catches a deviation an ordering comparison would accept', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'qa-rel-transform-'))
  const requests: unknown[] = []
  const server = createServer(async (req, res) => {
    if (req.method === 'GET') {
      res.end('ok')
      return
    }
    let raw = ''
    for await (const part of req) raw += part
    const body = JSON.parse(raw)
    requests.push(body)
    const quantity = body.localized ? 3.75 : (body.meters ?? body.centimeters / 100)
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ quantity }))
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.close()
    rmSync(root, { recursive: true, force: true })
  })
  save(join(root, 'mission.json'), {
    prompt: 'Conferir medidas',
    mode: 'explore',
    environment: 'lab',
    authorized: true,
    url: 'http://127.0.0.1:' + port(server),
    budget: { maxRuns: 4, maxSteps: 36 },
  })
  const run = <T>(fn: (ctx: RunContext) => T | Promise<T>) => withRun(root, 'trial', fn)
  const operation = 'Converter distância'
  await run((ctx) =>
    plan(ctx, {
      auto: false,
      risks: [{ title: 'Medida', reason: 'Conversão incorreta' }],
      operations: [operation],
    }),
  )
  const input = {
    hypothesis: 'Dobrar a distância dobra a quantidade convertida',
    expected: '4 m',
    alternative: 'Unidade diferente da solicitada',
    source: 'Contrato sintético',
    risks: ['R1'],
    operations: [{ name: operation, steps: [1, 4, 7, 10] }],
    relations: {
      ...relations,
      variants: [
        { body: { centimeters: 225 }, expected: 2.25 },
        { body: { centimeters: 400, localized: true }, transform: { scale: 2 } },
        { body: { meters: 5 }, transform: { offset: 3 } },
      ],
    },
  }
  for (const trial of [input, { replay: 'E1' }]) {
    const result = await run((ctx) => experiment(ctx, trial, runExperiment))
    assert.equal(result.status, 'failed', JSON.stringify(field(result, 'error')))
    assert.equal(field(field(result, 'error'), 'step'), 9)
    assert.equal(field(field(result, 'error'), 'actual'), 3.75)
    assert.equal(field(field(result, 'error'), 'expected'), 4)
    assert.deepEqual(result.uncheckedAssertions, [11, 12])
    const observations = field(result, 'observations')
    assert.ok(Array.isArray(observations))
    const measured = observations.find((row: unknown) => field(row, 'step') === 6)
    assert.equal(field(field(measured, 'value'), 'actual'), 2.25)
  }
  const requestPrefix = [
    relations.control.body,
    ...input.relations.variants.slice(0, 2).map((row) => row.body),
  ]
  assert.deepEqual(requests, [...requestPrefix, ...requestPrefix])
  const sealed = read<{ steps: { transform?: { scale: number } }[] }>(
    join(root, '.qa', 'E1', 'plan.json'),
  )
  assert.equal(sealed.steps[8]?.transform?.scale, 2)
  const summary = await run(schedule)
  assert.equal(present(present(summary.portfolio).operations[0]?.check).step, 9)
  assert.equal(present(present(summary.portfolio).operations[0]?.check).source, 7)

  const invalidControl = {
    ...input,
    relations: { ...input.relations, control: { ...relations.control, expected: 3 } },
  }
  const blocked = await run((ctx) => experiment(ctx, invalidControl, runExperiment))
  assert.equal(field(field(blocked, 'error'), 'step'), 3)
  assert.deepEqual(requests, [...requestPrefix, ...requestPrefix, relations.control.body])
  await assert.rejects(
    run((ctx) => experiment(ctx, input, () => assert.fail('orçamento esgotado'))),
    /orçamento esgotado/i,
  )
})
