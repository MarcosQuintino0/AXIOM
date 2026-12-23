import { createServer } from 'node:http'

import type { Profile } from './config.js'
import type { syncSources } from './sources.js'

export type Snapshot = Awaited<ReturnType<typeof syncSources>>
const checks = [
  { name: 'Convênio de 20% sobre R$ 200', path: '/basic', field: 'total', expected: '160' },
  {
    name: 'Somar um benefício de R$ 20 com teto de R$ 50',
    path: '/combined',
    field: 'total',
    expected: '150',
  },
  {
    name: 'Editar a observação e reabrir a cobrança',
    path: '/save',
    field: 'total',
    expected: '160',
  },
]
/** Disposable synthetic service with two deliberately faulty calculations. */
export async function laboratory() {
  const server = createServer((request, response) => {
    const discounted = 200 * 0.8
    const total =
      request.url === '/combined'
        ? discounted - 20
        : request.url === '/save'
          ? discounted * 0.8
          : discounted
    response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ total }))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('No lab port')
  const profile: Profile = {
    product: 'Clínica Demo',
    base: 'http://127.0.0.1:' + address.port,
    sources: { zoho: {}, projects: ['demo/api', 'demo/web'], ids: ['1842', '1843', '1844'] },
    scopes: [
      {
        id: '1842',
        version: 'lab-1',
        changes: [
          'API · Cálculo de descontos e edição de cobranças',
          'Web · Resumo do procedimento',
        ],
        coverage: ['Desconto simples em uma cobrança nova'],
        probes: checks,
      },
      {
        id: '1843',
        version: 'lab-1',
        changes: ['Consulta do valor líquido'],
        coverage: ['Desconto simples'],
        probes: checks.slice(0, 1),
      },
      { id: '1844', version: '', changes: ['Novo perfil de consulta'], coverage: [], probes: [] },
    ],
  }
  return { profile, close: () => server.close() }
}
/** Example metadata is separate from every live profile. Verification uses the running lab. */
export function examples(): Snapshot {
  return {
    tickets: [
      {
        id: '1842',
        title: 'Alteração no cálculo de desconto',
        description:
          'Aplicar 20% de desconto em um procedimento de R$ 200. A soma dos benefícios tem teto de R$ 50.',
        acceptanceCriteria: [
          'Aplicar o percentual sobre o valor original.',
          'Respeitar o teto ao combinar benefícios.',
          'Preservar o valor ao editar a observação.',
        ],
      },
      {
        id: '1843',
        title: 'Consulta do valor líquido',
        description: 'Consultar um procedimento de R$ 200 com desconto de 20%.',
        acceptanceCriteria: ['Retornar R$ 160.'],
      },
      {
        id: '1844',
        title: 'Novo perfil de atendimento',
        description: 'A alteração ainda está em desenvolvimento.',
        acceptanceCriteria: ['Mostrar apenas a fila da unidade.'],
      },
    ],
    pipelines: ['api', 'web'].flatMap((suite, index) =>
      Array.from({ length: 10 }, (_, offset) => ({
        project: 'demo/' + suite,
        id: 4582 - index - 2 * offset,
        ref: 'main',
        sha: index ? '284f00e' : '330ccae',
        status: !index && offset < 2 ? 'failed' : 'success',
        updated: new Date(Date.UTC(2026, 11, 23, 14 - offset, index ? 12 : 32)).toISOString(),
      })),
    ),
    gaps: [],
  }
}
