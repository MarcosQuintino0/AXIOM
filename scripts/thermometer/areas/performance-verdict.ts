import type { Par, Rodada } from '../../../src/contracts/performance.js'
import type { VerdictInput } from '../../../src/modules/performance/api/verdict.js'
import { load } from '../load.js'
import type { Area } from '../types.js'

type Verdict = typeof import('../../../src/modules/performance/api/verdict.js')
type Statistics = typeof import('../../../src/modules/performance/api/statistics.js')

interface Scenario {
  id: string
  /** Latency in ms of each pair: [original, changed]. */
  pairs: readonly (readonly [number, number])[]
  /** Difference of the original against itself, in percent. */
  noise?: number
  changed?: Partial<Rodada>
  different?: number
  method?: string
}

const same = (before: number, after: number, count = 5) =>
  Array.from({ length: count }, (_, index) => [before + index, after + index] as const)

// Real improvements: they must be accepted as proven.
const REAL: readonly Scenario[] = [
  { id: 'half-the-time', pairs: same(400, 200) },
  { id: 'clear-gain-some-noise', pairs: same(600, 380), noise: 8 },
  { id: 'modest-but-large-ms', pairs: same(900, 760), noise: 3 },
  { id: 'many-pairs', pairs: same(300, 190, 9), noise: 5 },
]

// Nothing proven: calling any of these a proven gain is a false alarm.
const UNPROVEN: readonly Scenario[] = [
  { id: 'same-time', pairs: same(400, 400) },
  { id: 'gain-inside-noise', pairs: same(400, 340), noise: 12 },
  { id: 'unstable-machine', pairs: same(400, 200), noise: 40 },
  { id: 'one-pair-against', pairs: [...same(400, 200, 4), [400, 520]] },
  { id: 'too-few-pairs', pairs: same(400, 200, 3) },
  { id: 'answers-changed', pairs: same(400, 200), different: 2 },
  { id: 'errors-after-change', pairs: same(400, 200), changed: { erros_percentual: 9 } },
  { id: 'load-not-delivered', pairs: same(400, 200), changed: { descartadas: 30 } },
  { id: 'write-api', pairs: same(400, 200), method: 'POST' },
  { id: 'tiny-absolute-gain', pairs: same(30, 24) },
  { id: 'slower', pairs: same(200, 300) },
]

const round = (id: string, time: number): Rodada => ({
  id,
  versao: id,
  inicio: '2026-01-01T00:00:00Z',
  respostas: 500,
  requisicoes_por_segundo: 10,
  erros_percentual: 0,
  conferencias_percentual: 100,
  descartadas: 0,
  mediana_ms: time / 2,
  p95_ms: time,
  p99_ms: time,
  maximo_ms: time,
  log: 'synthetic.log',
  resumo: 'synthetic.json',
})

const pairsOf = (scenario: Scenario): Par[] =>
  scenario.pairs.map(([before, after]) => ({
    ordem: 'original-alterada',
    original: round('original', before),
    alterada: { ...round('alterada', after), ...scenario.changed },
  }))

function input(scenario: Scenario, statistics: Statistics): VerdictInput {
  const pares = pairsOf(scenario)
  const noise = scenario.noise ?? 2
  return {
    pares,
    resumo: statistics.summarizePairs(pares, 'p95'),
    estabilidade: { diferenca_percentual: noise, limite_percentual: 25, estavel: noise <= 25 },
    equivalencia: {
      comparadas: 20,
      iguais: 20 - (scenario.different ?? 0),
      da_api: 10,
      diferencas: [],
    },
    consultas: null,
    metodo: scenario.method ?? 'GET',
    erroMaximoPercentual: 1,
  }
}

/** Whether a measured change is called proven, over fixed synthetic timings. */
export const performanceVerdict: Area = {
  name: 'Veredito de desempenho',
  async cases(root) {
    const { judge } = await load<Verdict>(root, 'src/modules/performance/api/verdict.ts')
    const statistics = await load<Statistics>(root, 'src/modules/performance/api/statistics.ts')
    const proven = (scenario: Scenario) =>
      judge(input(scenario, statistics)).situacao === 'comprovado'
    return [
      ...REAL.map((item) => ({ id: item.id, defect: true, check: () => Number(proven(item)) })),
      ...UNPROVEN.map((item) => ({
        id: item.id,
        defect: false,
        check: () => Number(!proven(item)),
      })),
    ]
  },
}
