import { createServer } from 'node:http'

import type { Profile } from './config.js'
import type { DetailSource } from './details.js'
import type { RunDetail } from './github.js'
import type { Pipeline, syncSources } from './sources.js'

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
const projects = ['api', 'web', 'jobs', 'performance', 'acessibilidade', 'confiabilidade'].map(
  (suite) => 'demo/' + suite,
)
const laterScopes = [
  {
    id: '1845',
    version: 'lab-1',
    changes: ['API · Total apresentado no recibo'],
    coverage: ['Desconto simples'],
    probes: [
      { name: 'Total do recibo com desconto', path: '/basic', field: 'total', expected: '160' },
    ],
  },
  {
    id: '1846',
    version: 'lab-1',
    changes: ['API · Benefício somado ao convênio'],
    coverage: [],
    probes: [
      { name: 'Benefício somado ao convênio', path: '/combined', field: 'total', expected: '150' },
    ],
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
    sources: { zoho: {}, projects, ids: ['1842', '1843', '1844', '1845', '1846'] },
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
      ...laterScopes,
    ],
  }
  return { profile, close: () => server.close() }
}
const tickets: Snapshot['tickets'] = [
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
  {
    id: '1845',
    title: 'Total apresentado no recibo',
    description: 'O recibo de um procedimento de R$ 200 deve considerar o desconto de 20%.',
    acceptanceCriteria: ['Mostrar o total de R$ 160.'],
  },
  {
    id: '1846',
    title: 'Benefício somado ao convênio',
    description: 'Somar um benefício de R$ 20 ao convênio, com teto total de R$ 50.',
    acceptanceCriteria: ['Cobrar R$ 150.', 'Respeitar o teto de benefícios.'],
  },
]

/** Ten hourly pipelines of one synthetic project, newest first. */
interface Series {
  suite: string
  sha: string
  /** UTC hour and minute of the newest run. */
  at: [hour: number, minute: number]
  /** Id of the newest run. Each hour has one run per project, so ids grow with time. */
  id: number
  status?: (offset: number) => string
}

const series: Series[] = [
  {
    suite: 'api',
    sha: '330ccae',
    at: [14, 32],
    id: 4582,
    status: (offset) => (offset < 2 ? 'failed' : 'success'),
  },
  { suite: 'web', sha: '284f00e', at: [14, 12], id: 4581 },
  {
    suite: 'jobs',
    sha: 'b71e2d4',
    at: [14, 5],
    id: 4580,
    status: (offset) => (offset === 5 ? 'failed' : 'success'),
  },
  {
    suite: 'performance',
    sha: '9ac0f13',
    at: [14, 38],
    id: 4583,
    status: (offset) => (offset ? 'success' : 'running'),
  },
  {
    suite: 'acessibilidade',
    sha: '5de8812',
    at: [13, 50],
    id: 4579,
    status: (offset) => (offset === 7 ? 'failed' : 'success'),
  },
]

const pipelines = ({ suite, sha, at: [hour, minute], id, status }: Series) =>
  Array.from({ length: 10 }, (_, offset) => ({
    project: 'demo/' + suite,
    id: id - offset * series.length,
    ref: 'main',
    sha,
    status: status?.(offset) ?? 'success',
    updated: new Date(Date.UTC(2026, 11, 23, hour - offset, minute)).toISOString(),
  }))

/** Example metadata is separate from every live profile. Verification uses the running lab. */
export function examples(): Snapshot {
  return {
    tickets: structuredClone(tickets),
    pipelines: series.flatMap(pipelines),
    gaps: ['GitLab, projeto demo/confiabilidade: acesso recusado (HTTP 403).'],
  }
}

const exampleTest = (name: string, failed: boolean) => ({
  name,
  file: 'exemplo',
  status: failed ? ('failed' as const) : ('passed' as const),
  seconds: 0.4,
  message: failed ? 'O teto de R$ 50 não foi respeitado' : '',
  expected: failed ? '150' : '',
  received: failed ? '140' : '',
  detail: failed ? 'Expected: 150\nReceived: 140' : '',
})
/** Jobs and tests of a synthetic pipeline. */
function exampleDetail(run: Pipeline): RunDetail {
  const failed = run.status === 'failed'
  const job = (id: number, name: string, status: string) => ({
    id,
    name,
    status,
    started: run.updated,
    ended: status === 'running' ? '' : run.updated,
    steps: [{ name: 'Rodar os testes', status }],
  })
  return {
    jobs: [job(run.id * 10, 'Preparar', 'success'), job(run.id * 10 + 1, 'Testes', run.status)],
    tests:
      run.status === 'running'
        ? undefined
        : [
            exampleTest('Benefícios com teto', failed),
            exampleTest('Convênio de 20% sobre R$ 200', false),
          ],
    gap: '',
  }
}

/** Answers like GitHub for the synthetic pipelines, without any network. */
export const exampleSource: DetailSource = {
  detail(project, id) {
    const run = examples().pipelines.find((item) => item.project === project && item.id === id)
    return Promise.resolve(
      run ? exampleDetail(run) : { jobs: [], tests: undefined, gap: 'execução desconhecida' },
    )
  },
  log: () => Promise.resolve('Log de exemplo. Nenhum pipeline real rodou.'),
}
