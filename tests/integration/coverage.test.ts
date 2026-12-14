import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'

import { main } from '../../src/cli.js'
import type {
  CoverageCounts,
  CoverageGap,
  CoverageReview,
  ExperimentResult,
  ExperimentStep,
} from '../../src/contracts/planning.js'
import { read, save, withRun } from '../../src/core/store.js'
import type { RunState } from '../../src/core/types.js'
import { combinations } from '../../src/modules/combinations.js'
import { coverageCounts } from '../../src/modules/coverage.js'
import { experiment } from '../../src/modules/investigation.js'
import { port, present } from '../support/fixtures.js'

const cli = fileURLToPath(new URL('../../src/cli.mjs', import.meta.url))

test('the matrix prioritizes interactions, honors exclusions and keeps projections separate from evidence', (t) => {
  const { send } = fixture(t)
  const matrix = {
    factors: { a: ['1', '2'], b: ['1', '2'], c: ['1', '2'] },
    exclude: [{ a: '1', b: '2' }],
    tried: [{ a: '1', b: '1', c: '1' }],
    limit: 1,
  }
  const first = send('map', { matrix })
  assert.equal(first.combinations, 6)
  assert.equal(first.feasiblePairs, 11)
  assert.equal(first.declaredPairs, 3)
  assert.equal(first.projectedPairs, 6)
  assert.equal(first.suggestions.length, 1)
  assert.equal(send('map', {}).counts.verified, 0)
  const full = combinations({ ...matrix, limit: 10 })
  assert.equal(full.projectedPairs, 11)
  assert.ok(full.suggestions.every(({ values: v }) => !(v.a === '1' && v.b === '2')))
  const tried = [...matrix.tried, ...full.suggestions.map((s) => s.values)]
  assert.deepEqual(combinations({ ...matrix, tried }).suggestions, [])
  assert.throws(() => combinations({ ...matrix, tried: [{ a: '1', b: '2', c: '2' }] }))
  assert.throws(() => combinations({ ...matrix, tried: [{ a: '1' }] }))
  assert.throws(() => combinations({ ...matrix, limit: 0 }))
  assert.throws(() => combinations({ factors: { a: ['x', 'x'], b: ['y', 'z'] } }))
})

test('the projected pairs match concrete combinations across six factors', () => {
  const keys = [...'abcdef']
  const factors = Object.fromEntries(keys.map((k) => [k, [...'123']]))
  const { suggestions, projectedPairs, feasiblePairs } = combinations({ factors, limit: 30 })
  const seen = new Set()
  for (const { values } of suggestions)
    for (const k of keys)
      for (const j of keys) {
        if (k < j) seen.add(k + values[k] + j + values[j])
      }
  assert.equal(feasiblePairs, 135)
  assert.equal(projectedPairs, seen.size)
  assert.equal(projectedPairs, feasiblePairs)
  assert.ok(suggestions.length < 30)
})
const statement = {
  hypothesis: 'O valor salvo é igual à entrada',
  expected: 'O valor original reaparece na leitura',
  alternative: 'A tela mostra uma cópia anterior',
  source: 'guia.md:4',
}
const contract = { statement: statement.expected, source: statement.source, priority: 'high' }
const hypothesis = {
  statement: statement.hypothesis,
  alternative: statement.alternative,
  discriminator: 'Leia após mudar o estado inicial',
  rules: ['C1'],
  risks: ['R1'],
}
const assertValue = {
  action: 'assert',
  operator: 'equals',
  actual: { target: 'output' },
  expected: 'novo',
}

function fixture(
  t: TestContext,
  budget: Record<string, unknown> = {},
  url = 'http://127.0.0.1:3211',
) {
  const root = mkdtempSync(join(tmpdir(), 'qa-coverage-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  interface CoverageCommandResult {
    combinations: number
    feasiblePairs: number
    declaredPairs: number
    projectedPairs: number
    suggestions: unknown[]
    reviews: CoverageReview[]
    added: { rules: string[]; hypotheses: string[]; decisions: string[]; links: string[] }
    counts: CoverageCounts
    priorities: CoverageGap[]
    throughRun: string | null
    next: CoverageGap | null
    totals: Record<string, number>
    links: Array<{ unchecked: number[]; checked: { step: number; outcome: string }[] }>
  }
  const send = (command: string, body?: unknown): CoverageCommandResult =>
    JSON.parse(
      execFileSync(process.execPath, [cli, '--root', root, command], {
        input: body === undefined ? undefined : '\uFEFF' + JSON.stringify(body),
        encoding: 'utf8',
      }),
    )
  const run = (steps: ExperimentStep[], response: ExperimentResult, risks = ['R1']) =>
    withRun(root, 'run', (ctx) =>
      experiment(ctx, { ...statement, steps, risks }, async () => response),
    )
  save(join(root, 'mission.json'), {
    environment: 'lab',
    authorized: true,
    mode: 'explore',
    prompt: 'Verificar gravação e histórico',
    url,
    budget,
  })
  send('plan', {
    auto: false,
    risks: [
      {
        title: 'Gravação',
        reason: 'A alteração precisa sobreviver a uma nova leitura',
        priority: 'high',
      },
      {
        title: 'Histórico',
        reason: 'A versão anterior alimenta outras operações',
        priority: 'medium',
      },
    ],
  })
  return { root, send, run }
}

test('map via stdin and critic distinguish planning, mismatches, blockers and untested risks', async (t) => {
  const { root, send, run } = fixture(t, { maxRuns: 1 })
  const declared = send('map', {
    rules: [contract],
    hypotheses: [hypothesis],
    decisions: [
      {
        subject: 'C1',
        action: 'approve',
        reason: 'O guia da versão exige persistência',
        considered: ['R2'],
      },
    ],
  })
  assert.deepEqual(declared.added, {
    rules: ['C1'],
    hypotheses: ['Q1'],
    decisions: ['D1'],
    links: [],
  })
  assert.equal(declared.counts.approved, 1)
  assert.equal(declared.counts.attempted, 0)

  await run([{ action: 'snapshot' }, assertValue, assertValue], {
    status: 'failed',
    observations: [{ step: 1, action: 'snapshot', value: {} }],
    error: { step: 2, action: 'assert', actual: 'anterior', expected: 'novo' },
  })
  assert.deepEqual((await main(root, ['digest', 'E1'])).uncheckedAssertions, [3])
  assert.equal(send('map', {}).counts.verified, 0)
  const linked = send('map', {
    links: [
      {
        rule: 'C1',
        hypothesis: 'Q1',
        run: 'E1',
        role: 'challenge',
        assertions: [2, 3],
        condition: 'Leitura após alteração',
      },
    ],
  })
  assert.equal(linked.counts.verified, 1)
  assert.equal(linked.counts.divergent, 1)
  const review = send('critic')
  assert.equal(review.throughRun, 'E1')
  assert.equal(review.next, null)
  assert.equal(review.totals['untested-risk'], 1)
  assert.equal(review.totals['missing-contrast'], 1)
  assert.deepEqual(
    present(review.priorities.find((gap) => gap.kind === 'unreached-assertions')).assertions,
    [3],
  )
  const view = send('map', {})
  assert.deepEqual(present(view.links[0]).checked, [{ step: 2, outcome: 'failed' }])
  assert.deepEqual(present(view.links[0]).unchecked, [3])
  assert.deepEqual(view.reviews[0], review)
  assert.deepEqual(await withRun(root, 'measure', coverageCounts), view.counts)
})

test('controls and variations require valid results from separate plans', async (t) => {
  const { send, run } = fixture(t)
  const passed = {
    status: 'passed',
    observations: [
      { step: 1, action: 'assert' },
      { step: 2, action: 'assert' },
    ],
  }
  const literal = { action: 'assert', operator: 'equals', actual: 1, expected: 1 }
  await run([literal, assertValue], passed)
  send('map', {
    rules: [{ ...contract, status: 'approved', reason: 'Guia da versão' }],
    hypotheses: [{ run: 'E1', rules: ['C1'], discriminator: hypothesis.discriminator }],
    links: [
      {
        rule: 'C1',
        hypothesis: 'Q1',
        run: 'E1',
        role: 'control',
        assertions: [1],
        condition: 'Valor conhecido',
      },
    ],
  })
  assert.equal(send('map', {}).counts.verified, 0)
  await run([literal, assertValue], passed)
  send('map', {
    links: [
      {
        rule: 'C1',
        hypothesis: 'Q1',
        run: 'E2',
        role: 'control',
        assertions: [2],
        condition: 'Entrada válida conhecida',
      },
      {
        rule: 'C1',
        hypothesis: 'Q1',
        run: 'E1',
        role: 'challenge',
        assertions: [2],
        condition: 'Repete o mesmo plano',
      },
    ],
  })
  assert.equal(send('map', {}).counts.verified, 1)
  assert.equal(send('map', {}).counts.contrasted, 0)
  await run([literal, { ...assertValue, expected: 'outro' }], passed)
  const result = send('map', {
    links: [
      {
        rule: 'C1',
        hypothesis: 'Q1',
        run: 'E3',
        role: 'challenge',
        assertions: [2],
        condition: 'Mudou só o esperado',
      },
    ],
  })
  assert.equal(result.counts.contrasted, 0)
  await run([{ action: 'click', target: 'button' }, assertValue], {
    status: 'passed',
    observations: [
      { step: 1, action: 'click' },
      { step: 2, action: 'assert' },
    ],
  })
  const varied = send('map', {
    links: [
      {
        rule: 'C1',
        hypothesis: 'Q1',
        run: 'E4',
        role: 'challenge',
        assertions: [2],
        condition: 'Após ação do usuário',
      },
    ],
  })
  assert.equal(varied.counts.contrasted, 1)
  assert.equal(send('critic').totals['missing-contrast'], undefined)
})

test('the critic closes the contrast only when setup changes before the asserted capture', async (t) => {
  const { send, run } = fixture(t)
  const capture = { action: 'api', url: '/registro', saveAs: 'registro' }
  const assertion = { ...assertValue, actual: { ref: 'registro', path: ['body', 'valor'] } }
  const result = (step: number) => ({
    status: 'passed',
    observations: [{ step, action: 'assert' }],
  })
  const link = (run: string, role: string, step: number, condition: string) => ({
    run,
    role,
    rule: 'C1',
    hypothesis: 'Q1',
    assertions: [step],
    condition,
  })
  await run([capture, assertion], result(2))
  send('map', {
    rules: [{ ...contract, status: 'approved', reason: 'Guia da versão' }],
    hypotheses: [hypothesis],
    links: [link('E1', 'control', 2, 'Entrada conhecida')],
  })
  await run([capture, { action: 'api', url: '/auxiliar' }, assertion], result(3))
  assert.equal(
    send('map', { links: [link('E2', 'challenge', 3, 'Consulta auxiliar')] }).counts.contrasted,
    0,
  )
  await run(
    [{ ...capture, method: 'GET', format: 'json', resolveRefs: false }, assertion],
    result(2),
  )
  assert.equal(
    send('map', { links: [link('E3', 'challenge', 2, 'Uma nova descrição da leitura')] }).counts
      .contrasted,
    0,
  )
  assert.equal(send('critic').totals['missing-contrast'], 1)
  await run([{ ...capture, query: { versao: 'anterior' } }, assertion], result(2))
  assert.equal(
    send('map', { links: [link('E4', 'challenge', 2, 'Registro de uma versão anterior')] }).counts
      .contrasted,
    1,
  )
  assert.equal(send('critic').totals['missing-contrast'], undefined)
})

test('discards invalid links without partial writes and rejects tampered evidence', async (t) => {
  const { root, run } = fixture(t)
  const request = join(root, 'map.json')
  await run([{ action: 'snapshot' }, assertValue], {
    status: 'passed',
    observations: [{ step: 2, action: 'assert' }],
  })
  const entry = {
    rule: 'C1',
    hypothesis: 'Q1',
    run: 'E1',
    role: 'control',
    assertions: [1],
    condition: 'Entrada conhecida',
  }
  save(request, { rules: [contract], hypotheses: [hypothesis], links: [entry] })
  await assert.rejects(main(root, ['map', request]), /passos de asserção/)
  assert.equal(read<RunState>(join(root, '.qa', 'state.json')).coverage, undefined)
  save(request, {
    rules: [contract],
    hypotheses: [hypothesis],
    links: [{ ...entry, assertions: [2] }],
  })
  await main(root, ['map', request])
  assert.equal(read<RunState>(join(root, '.qa', 'state.json')).coverage?.links[0]?.id, 'L1')
  save(join(root, '.qa', 'E1', 'result.json'), { status: 'passed' })
  await assert.rejects(main(root, ['critic']), /Evidência alterada: E1/)
})

test('verifies a rule with the assertion recorded by a browser run', async (t) => {
  const server = createServer((_, response) => {
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    response.end('<!doctype html><title>Pedido</title><output>novo</output>')
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(
    () =>
      new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      ),
  )
  const { root, send } = fixture(t, {}, 'http://127.0.0.1:' + port(server))
  send('map', {
    rules: [{ ...contract, status: 'approved', reason: 'Guia da versão' }],
    hypotheses: [hypothesis],
  })
  const request = join(root, 'run.json')
  save(request, { ...statement, risks: ['R1'], steps: [assertValue] })
  const result = await main(root, ['run', request])
  assert.equal(result.status, 'passed')
  assert.equal((await main(root, ['digest', result.id])).verifiedAssertions, 1)
  send('map', {
    links: [
      {
        rule: 'C1',
        hypothesis: 'Q1',
        run: result.id,
        role: 'control',
        assertions: [1],
        condition: 'Valor conhecido na interface',
      },
    ],
  })
  assert.equal(send('critic').counts.verified, 1)
  const orient = await main(root, ['orient'])
  for (const example of ['plan {', 'map {', 'run {', 'close {']) assert.ok(orient.includes(example))
})
