import type { Screen, Screens } from '../../src/modules/performance/report/screens.js'

/** A screen with one visit, for the text beside the circle. */
export function oneVisit(time: number, change: Partial<Screen['tela']> = {}): Screen {
  const image = { dados: '', extensao: 'png' as const, largura: 0, altura: 0 }
  return {
    captura: image,
    rede: image,
    tela: {
      formato: 'performance-tela-v1',
      id: 'x',
      nome: 'Pedidos > Lista',
      ambiente: 'local',
      local: true,
      versao: 'original',
      api: 'GET /orders',
      inicio: '2026-01-10T13:00:00Z',
      visitas: [{ endereco: 'http://127.0.0.1:1/orders?size=100', status: 200, tempo_ms: time }],
      mediana_ms: time,
      navegador: 'x',
      imagens: { tela: 'a', rede: 'b' },
      visita_da_imagem: 0,
      ...change,
    },
  }
}

/** Texts of a before and an after of the same screen. */
export const pair = (before: number, after: number): Screens => ({
  antes: oneVisit(before),
  depois: oneVisit(after, { versao: 'alterada' }),
})
