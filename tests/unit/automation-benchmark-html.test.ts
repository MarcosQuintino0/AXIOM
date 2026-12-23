import assert from 'node:assert/strict'
import { test } from 'node:test'

import { renderBenchmark } from '../../src/modules/automation/maintenance/benchmark/html.js'
import { translate } from '../../src/modules/automation/maintenance/benchmark/html-sections.js'
import type {
  BenchmarkReport,
  LaboratoryReport,
  ProfileView,
} from '../../src/modules/automation/maintenance/benchmark/model.js'

const summary = { samples: 3, median: 1234.5678, p95: 2000, min: 1000, max: 2000 }

function profile(id: string, filled: boolean): ProfileView {
  const value = filled ? summary : null
  return {
    id,
    workers: 4,
    fullyParallel: filled,
    runs: 3,
    duration: value,
    utilizationPercent: filled ? 55.55 : null,
    phases: { preparation: value, transport: value, readback: value, cleanup: value },
    job: {
      setup: value,
      runner: value,
      artifacts: value,
      calls: value,
      cpuMs: value,
      peakMemoryMb: value,
      tokens: value,
    },
  }
}

function lab(extra: Partial<LaboratoryReport> = {}): LaboratoryReport {
  return {
    id: 'orders-lab',
    product: 'orders',
    version: 'v7',
    environment: 'local',
    capacity: { cores: 4, maxWorkers: 4, memoryMb: null, workerMemoryMb: null },
    reference: 'serial',
    runs: [],
    performance: {
      profiles: [],
      comparisons: [],
      bottlenecks: [],
      unstable: [],
      infrastructure: [],
    },
    distribution: [],
    adaptive: {
      basis: 'estimate',
      workers: null,
      fullyParallel: null,
      ceiling: 4,
      reasons: ['no-history'],
    },
    qualification: [],
    ...extra,
  }
}

function report(extra: Partial<BenchmarkReport> = {}): BenchmarkReport {
  return {
    schema: 1,
    kind: 'automation-benchmark',
    purpose: 'qualification',
    status: 'pending',
    acceptance: 'not-granted',
    coverage: { required: [], covered: [], missing: [], reasons: [] },
    laboratories: [lab()],
    ...extra,
  }
}

const has = (page: string, ...texts: string[]) => {
  for (const text of texts) assert.ok(page.includes(text), `missing: ${text}`)
}

test('renders a deterministic offline page with a restrictive policy', () => {
  const page = renderBenchmark(report())
  assert.equal(page, renderBenchmark(report()))
  has(
    page,
    '<html lang="pt-BR">',
    "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'",
    'não concede aceite',
    'Produto: <b>orders</b>. Versão: <b>v7</b>. Ambiente: <b>local</b>',
    'prefers-color-scheme:dark',
    '@media print',
  )
  assert.doesNotMatch(page, /<script|<link|<img|url\(|@import|https?:/u)
})

test('shows empty states and never prints zero for a missing measurement', () => {
  const performance = { ...lab().performance, profiles: [profile('empty', false)] }
  const page = renderBenchmark(report({ laboratories: [lab({ performance })] }))
  has(
    page,
    'sem medição',
    'Nenhuma comparação disponível.',
    'Nenhum gargalo identificado.',
    'Nenhum perfil foi avaliado.',
    'Sem estimativa disponível.',
    'Workers: sem sugestão. Paralelo total: sem sugestão.',
    'Sem histórico de duração',
  )
  assert.doesNotMatch(page, />0(?: ms| MB|%)?</u)
})

test('states that a diagnostic does not qualify', () => {
  const page = renderBenchmark(report({ purpose: 'diagnostic', status: 'diagnostic' }))
  has(page, 'não qualifica nenhum perfil', 'Situação geral: <b>Diagnóstico</b>')
})

test('presents measurements, problems, lanes and suggestion', () => {
  const gain = { ...summary, median: 25.04, interval: { low: 20, high: 30 } }
  const change = { pairs: 10, referenceMs: 100, candidateMs: 200, deltaMs: 100, deltaPercent: null }
  const page = renderBenchmark(
    report({
      coverage: {
        required: ['orders-lab', 'other'],
        covered: ['orders-lab'],
        missing: ['other'],
        reasons: ['pending'],
      },
      laboratories: [
        lab({
          runs: [
            {
              id: 'r1',
              profile: 'four',
              pair: 1,
              warmup: false,
              executor: 'ci',
              durationMs: 5,
              issues: ['odd-code'],
            },
          ],
          performance: {
            profiles: [profile('four', true)],
            comparisons: [
              {
                candidate: 'four',
                pairs: [],
                gain,
                cases: [
                  { caseId: 'ORD-1', state: 'regressed', ...change },
                  { caseId: 'ORD-2', state: 'improved', ...change },
                ],
              },
              { candidate: 'no-gain', pairs: [], gain: null, cases: [] },
              { candidate: 'no-interval', pairs: [], gain: { ...gain, interval: null }, cases: [] },
            ],
            bottlenecks: [{ profile: 'four', caseId: 'ORD-3', medianMs: 9, sharePercent: 40 }],
            unstable: [
              {
                caseId: 'ORD-4',
                kinds: ['retry', 'between-runs'],
                sources: ['history'],
                attempts: 3,
                unsuccessful: 1,
              },
            ],
            infrastructure: [{ run: 'r1', caseId: null, code: 'runner-error' }],
          },
          distribution: [
            {
              profile: 'four',
              workers: 2,
              basis: 'estimate',
              estimatedMs: 10,
              lanes: [
                { lane: 1, estimatedMs: 10, groups: ['stock'] },
                { lane: 2, estimatedMs: 5, groups: [] },
              ],
              withoutHistory: ['ORD-9'],
            },
          ],
          adaptive: {
            basis: 'estimate',
            workers: 2,
            fullyParallel: false,
            ceiling: 3,
            reasons: ['unstable-at: 4', 'mystery: 2'],
          },
        }),
      ],
    }),
  )
  has(
    page,
    'Ausentes: other.',
    'Pendências de cobertura: Pendente.',
    '1234,568 ms',
    '55,5%',
    '25%',
    '20% a 30%',
    'sem intervalo',
    'ORD-1',
    'Piorou',
    'Mudou entre tentativas, Mudou entre execuções',
    'Erro do executor fora dos testes',
    'sem caso',
    'odd-code',
    'style="width:50.0%"',
    '(estimativa)',
    'Unidades: stock',
    'Casos sem histórico: ORD-9',
    'Paralelo total: não',
    'Instabilidade observada com workers: 4',
    'mystery: 2',
    '1234,568 MB',
  )
  assert.ok(!page.includes('ORD-2'))
})

test('shows qualification criteria, controls and defects with words', () => {
  const page = renderBenchmark(
    report({
      laboratories: [
        lab({
          qualification: [
            {
              candidate: 'four',
              status: 'rejected',
              criteria: [{ code: 'controls', verdict: 'not-met', reasons: ['unknown-reason'] }],
              controls: [{ id: 'ok', profile: 'four', state: 'false-positive', reason: 'gain' }],
              defects: [
                { id: 'd1', profile: 'four', caseId: 'ORD-1', state: 'not-detected', reason: 'x' },
              ],
            },
            {
              candidate: 'two',
              status: 'evidence-sufficient',
              criteria: [],
              controls: [],
              defects: [],
            },
          ],
        }),
      ],
    }),
  )
  has(
    page,
    'Perfil four: Rejeitado',
    'Perfil two: Evidência suficiente',
    'Controles',
    'Não atendido',
    'unknown-reason',
    'Falso positivo',
    'Não detectado',
    'Nenhum critério avaliado.',
  )
})

test('cuts long lists at fifty rows and says how many remain', () => {
  const ids = Array.from({ length: 53 }, (_, index) => `CASE-${index + 100}`)
  const lanes = ids.map((_, index) => ({ lane: index + 1, estimatedMs: 0, groups: ids }))
  const page = renderBenchmark(
    report({
      laboratories: [
        lab({
          performance: {
            ...lab().performance,
            bottlenecks: ids.map((caseId) => ({
              profile: 'p',
              caseId,
              medianMs: 1,
              sharePercent: 1,
            })),
          },
          distribution: [
            {
              profile: 'p',
              workers: 53,
              basis: 'estimate',
              estimatedMs: null,
              lanes,
              withoutHistory: ids,
            },
          ],
        }),
      ],
    }),
  )
  has(
    page,
    'Mais 3 linhas estão no JSON.',
    'Mais 3 faixas estão no JSON.',
    '(mais 3 no JSON)',
    'estimativa de sem medição',
    'style="width:0.0%"',
  )
  assert.ok(!page.includes('<th scope="row">CASE-150</th>'))
  assert.ok(!page.includes('Faixa 51:'))
})

test('escapes markup in identifiers, products, codes and reasons', () => {
  const attack = '"><img src=x onerror=alert(1)>'
  const page = renderBenchmark(
    report({
      coverage: { required: [attack], covered: [attack], missing: [attack], reasons: [attack] },
      laboratories: [
        lab({
          id: attack,
          product: attack,
          version: attack,
          environment: attack,
          reference: attack,
          runs: [
            {
              id: attack,
              profile: attack,
              pair: 1,
              warmup: false,
              executor: 'local',
              durationMs: 1,
              issues: [attack],
            },
          ],
          distribution: [
            {
              profile: attack,
              workers: 1,
              basis: 'estimate',
              estimatedMs: 1,
              lanes: [{ lane: 1, estimatedMs: 1, groups: [attack] }],
              withoutHistory: [attack],
            },
          ],
          adaptive: {
            basis: 'estimate',
            workers: 1,
            fullyParallel: true,
            ceiling: 1,
            reasons: [attack],
          },
          qualification: [
            {
              candidate: attack,
              status: 'pending',
              criteria: [{ code: 'gain', verdict: 'pending', reasons: [attack] }],
              controls: [{ id: attack, profile: attack, state: 'pending', reason: attack }],
              defects: [],
            },
          ],
        }),
      ],
    }),
  )
  assert.ok(!page.includes('<img'))
  has(page, '&quot;&gt;&lt;img', 'Paralelo total: sim')
})

test('translates known codes and keeps unknown ones, including prototype names', () => {
  assert.equal(translate('cases-without-history: 3'), 'Casos sem histórico: 3')
  assert.equal(translate('constructor'), 'constructor')
  assert.equal(translate('other: 1: 2'), 'other: 1: 2')
})

test('translates execution and trial codes, keeping their suffix', () => {
  const expected = new Map([
    ['capture-scope-differs: r1', 'Escopo da captura diferente: r1'],
    ['test-revision-differs', 'Revisão de testes diferente'],
    ['planned-attempt-missing', 'Tentativa planejada sem captura'],
    ['retry-unplanned', 'Retry fora do plano'],
    ['run-repeated: d1', 'Run repetido: d1'],
    ['baseline-unproven: d1', 'Base não comprova a comparação: d1'],
    ['effect-comparison-unconfirmed', 'Comparação do efeito não confirmada'],
    ['control-skipped: c1', 'Controle ignorado: c1'],
    ['parallel-unknown', 'Paralelismo não informado'],
    ['no-results', 'Sem resultados'],
    ['phases-differ: pair 2', 'Fases diferentes: pair 2'],
    ['delivery-role-conflict: c1', 'Mesma entrega usada como controle e defeito: c1'],
  ])
  for (const [code, label] of expected) assert.equal(translate(code), label)
})
