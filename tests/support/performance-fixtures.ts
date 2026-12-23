import type { Par, Rodada } from '../../src/contracts/performance.js'

/** Synthetic healthy round with enough responses for p99. */
export function round(p99: number, change: Partial<Rodada> = {}): Rodada {
  return {
    id: 'r',
    versao: 'v',
    inicio: '2026-01-01T00:00:00Z',
    respostas: 1200,
    requisicoes_por_segundo: 20,
    erros_percentual: 0,
    conferencias_percentual: 100,
    descartadas: 0,
    mediana_ms: p99 / 3,
    p95_ms: p99 * 0.8,
    p99_ms: p99,
    maximo_ms: p99 * 2,
    log: 'k6.log',
    resumo: 'resumo.json',
    ...change,
  }
}

export function pairs(values: readonly [number, number][]): Par[] {
  return values.map(([before, after], index) => ({
    ordem: index % 2 ? 'alterada-original' : 'original-alterada',
    original: round(before),
    alterada: round(after),
  }))
}
