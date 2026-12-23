import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import type {
  Achado,
  AchadosFile,
  Comparacao,
  Consulta,
  Rodada,
} from '../../src/contracts/performance.js'
import { digest } from '../../src/core/shared/hash.js'
import type { LoadedPerformanceMission } from '../../src/modules/performance/mission.js'
import { summarizePairs } from '../../src/modules/performance/statistics.js'
import { verdictOf } from '../../src/modules/performance/verdict.js'

/*
 * FICTITIOUS DATA. Products, sources, numbers and logs below were invented to exercise the
 * reports. Nothing here was measured.
 */

const service = `package loja.pedidos;

class PedidoService {
  Pagina listar(Filtro filtro) {
    Pagina pagina = pedidos.findAll(filtro);
    pagina.forEach(pedido -> pedido.getItens().size());
    return pagina;
  }
}
`

const products = `package loja.produtos;

class ProdutoService {
  List<Produto> buscar(String texto) {
    return produtos.buscar(texto).stream().map(this::comEstoque).toList();
  }
}
`

const serviceFile = 'src/PedidoService.java'
const productsFile = 'src/ProdutoService.java'

function put(root: string, name: string, content: string): void {
  const file = path.join(root, name)
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, content)
}

function round(
  folder: string,
  id: string,
  version: string,
  p99: number,
  p95?: number,
  errors = 0,
): Rodada {
  const round: Rodada = {
    id,
    versao: version,
    inicio: '2026-01-10T12:00:00Z',
    respostas: 1200,
    requisicoes_por_segundo: 20,
    erros_percentual: errors,
    conferencias_percentual: 100,
    descartadas: 0,
    mediana_ms: Math.round(p99 * 0.3),
    p95_ms: p95 ?? Math.round(p99 * 0.6),
    p99_ms: p99,
    maximo_ms: Math.round(p99 * 1.4),
    log: `rodadas/${id}/k6.log`,
    resumo: `rodadas/${id}/resumo.json`,
  }
  put(
    folder,
    round.log,
    [
      'DADOS FICTÍCIOS de teste',
      '  authorization: Bearer abcdefghijklmnop123456',
      'running (0m30.0s), 00/50 VUs, 600 complete and 0 interrupted iterations',
      'medicao   [  50% ] 01/50 VUs  30s/1m0s  20.00 iters/s',
      'Resumo da medição (sem o aquecimento)',
      'http_reqs 1200 (20/s)',
      `http_req_duration med=${round.mediana_ms}ms p(95)=${round.p95_ms}ms p(99)=${p99}ms max=${round.maximo_ms}ms`,
      `http_req_failed ${errors}%`,
      'checks 100%',
      'dropped_iterations 0',
      '',
      'running (1m00.0s), 00/50 VUs, 1200 complete and 0 interrupted iterations',
    ].join('\n'),
  )
  const summary = { formato: 'k6-resumo-v1', cenario: 'medicao', ...round }
  put(folder, round.resumo, `${JSON.stringify(summary)}\n`)
  put(folder, `rodadas/${id}/rodada.json`, JSON.stringify(round))
  put(folder, `rodadas/${id}/execucao.json`, '{"codigo":0}')
  return round
}

export interface Measured {
  id: string
  api: string
  before: number[]
  after: number[]
  queries: { before: Consulta[]; after: Consulta[] }
  /** p95 of each round, when it must not follow the p99. */
  p95?: { before: number[]; after: number[] }
  /** Version of the original arm, when the comparison is stacked on another change. */
  base?: string
  /** Failed calls of every pair, in percent. */
  errors?: number
  diff?: string
}

/** A diff that changes `changed` files and deletes the `removed` ones, as git writes it. */
export function diffOf(changed: readonly string[], removed: readonly string[] = []): string {
  const header = (before: string, after: string) => [`--- ${before}`, `+++ ${after}`, '@@ -1 +1 @@']
  return [
    ...changed.flatMap((file) => [...header(`a/${file}`, `b/${file}`), '-antes', '+depois']),
    ...removed.flatMap((file) => [...header(`a/${file}`, '/dev/null'), '-antes']),
    '',
  ].join('\n')
}

export const fictitiousDiff = [
  '--- a/PurchaseOrder.java',
  '+++ b/PurchaseOrder.java',
  '@@ -40,3 +40,4 @@',
  '+  @BatchSize(size = 100)',
  '   @OneToMany(mappedBy = "order", cascade = CascadeType.ALL, orphanRemoval = true)',
  '-  private List<OrderItem> items;',
  '+  private List<OrderItem> items = new ArrayList<>();',
  '',
].join('\n')

/** Record a diff the way the comparison command does. */
export function recordDiff(
  folder: string,
  id: string,
  content: string,
): NonNullable<Comparacao['mudanca']> {
  const arquivo = `comparacoes/${id}.diff`
  put(folder, arquivo, content)
  return { arquivo, sha256: digest(content) }
}

/** Two arms of the original whose difference is 2.1%. */
function stability(
  folder: string,
  id: string,
  reference: number,
  base: string,
): Comparacao['estabilidade'] {
  round(folder, `${id}-estab-1a`, base, reference)
  round(folder, `${id}-estab-1b`, base, reference * 0.979)
  return { diferenca_percentual: 2.1, limite_percentual: 25, estavel: true }
}

function comparison(folder: string, data: Measured): Comparacao {
  const base = data.base ?? 'original'
  const pares: Comparacao['pares'] = data.before.map((value, index) => {
    const arm = (name: 'original' | 'alterada', p99: number, p95?: number) => {
      const version = name === 'original' ? base : name
      return round(folder, `${data.id}-p${index + 1}-${name}`, version, p99, p95, data.errors)
    }
    return {
      ordem: index % 2 ? 'alterada-original' : 'original-alterada',
      original: arm('original', value, data.p95?.before[index]),
      alterada: arm('alterada', data.after[index] ?? 0, data.p95?.after[index]),
    }
  })
  const built: Comparacao = {
    formato: 'performance-comparacao-v1',
    id: data.id,
    teste: `testes/${data.id}.teste.ts`,
    api: data.api,
    medida_principal: 'p99',
    original: base,
    alterada: 'alterada',
    estabilidade: stability(folder, data.id, data.before[0] ?? 0, base),
    pares,
    resumo: summarizePairs(pares, 'p99'),
    equivalencia: { comparadas: 200, iguais: 200, diferencas: [], da_api: 100 },
    consultas: { original: data.queries.before, alterada: data.queries.after },
    veredito: { situacao: 'inconclusivo', motivos: [] },
    mudanca: recordDiff(folder, data.id, data.diff ?? fictitiousDiff),
    ambiente: { Máquina: 'fictícia, 8 núcleos', Massa: '100 mil pedidos fictícios' },
  }
  built.veredito = verdictOf(built, { erroMaximoPercentual: 1, metaAlcancada: false })
  return built
}

const query = (sql: string, calls: number, time: number): Consulta => ({
  sql,
  chamadas_por_requisicao: calls,
  tempo_medio_ms: time,
  linhas_por_requisicao: calls,
})

const columns = (table: string, total: number) =>
  Array.from({ length: total }, (_, index) => `${table}.coluna_ficticia_${index + 1}`).join(',')

/** About 900 characters, like the statements an ORM writes. */
export const orderQuery = `select ${columns('p1_0', 34)} from purchase_order p1_0 where p1_0.tenant_id=$1 order by p1_0.created_at desc offset $2 rows fetch first $3 rows only`

export const fictitiousMeasured: readonly Measured[] = [
  {
    id: 'listar-pedidos',
    api: 'GET /orders',
    before: [500, 520, 488, 505, 496],
    after: [200, 212, 196, 190, 205],
    queries: {
      before: [
        query(orderQuery, 1, 6),
        query('select i.* from order_item i where i.order_id = $1', 100, 0.9),
      ],
      after: [
        query(orderQuery, 1, 6),
        query('select i.* from order_item i where i.order_id = any($1)', 1, 8),
      ],
    },
  },
  {
    id: 'buscar-produtos',
    api: 'GET /products',
    before: [310, 300, 325, 305, 315],
    after: [270, 268, 290, 262, 281],
    queries: {
      before: [query('select p.* from product p where p.name ilike $1', 1, 40)],
      after: [query('select p.* from product p where p.name ilike $1', 1, 31)],
    },
  },
]

const code = {
  id: 'n-mais-um',
  tipo: 'codigo',
  mostra: 'Os itens são carregados um pedido por vez',
  arquivo: serviceFile,
  linha: 6,
  trecho: 'pagina.forEach(pedido -> pedido.getItens().size());',
} as const

function finding(changes: Partial<Achado> & Pick<Achado, 'id' | 'titulo' | 'api'>): Achado {
  return {
    prioridade: 'media',
    explicacao: 'A chamada faz trabalho repetido no banco conforme a lista cresce.',
    causa: { texto: 'O serviço pede os itens de um pedido por vez.', evidencias: [code.id] },
    solucao: {
      texto: 'Buscar os itens de vários pedidos juntos.',
      alternativa: 'Uma única consulta com junção, que com paginação carregaria tudo na memória.',
    },
    riscos: [
      {
        alvo: 'Ordem dos itens dentro do pedido',
        descricao: 'A lista não tem ordenação definida.',
        situacao: 'possivel-impacto',
        evidencias: [code.id],
      },
      {
        alvo: 'Outras listagens',
        descricao: 'Só há uma listagem de pedidos no código.',
        situacao: 'nenhum-impacto-encontrado',
        evidencias: ['usos'],
      },
      {
        alvo: 'Tela que mostra a lista',
        descricao: 'Pode depender da ordem dos itens.',
        situacao: 'nao-verificado',
        evidencias: [],
        motivo: 'O código da tela não estava disponível.',
      },
    ],
    evidencias: [
      { ...code },
      {
        id: 'usos',
        tipo: 'busca',
        mostra: 'Quem mais lista pedidos',
        texto: 'pedidos.findAll',
        ocorrencias: [`${serviceFile}:5`],
      },
      {
        id: 'plano',
        tipo: 'arquivo',
        mostra: 'Plano de execução',
        arquivo: 'diagnosticos/plano.txt',
      },
    ],
    condicoes: 'Backend e banco locais, carga constante e 100 pedidos por página.',
    nao_verificado: ['Banco em outro servidor', 'Volume real de produção'],
    reproduzir: ['Restaurar a massa fictícia', 'Rodar k6 run testes/listar-pedidos.teste.ts'],
    criterios_de_aceite: [
      'O número de consultas não cresce com o tamanho da página.',
      'O p99 melhora pelo menos 20% no mesmo cenário.',
      'Os testes existentes continuam passando.',
    ],
    desfazer: 'Remover a anotação. Não há mudança no banco.',
    ...changes,
  }
}

export function fictitiousFindings(): AchadosFile {
  return {
    formato: 'performance-achados-v1',
    achados: [
      finding({
        id: 'PERF-001',
        titulo: 'Listar pedidos está lenta porque faz uma consulta para cada pedido',
        api: 'GET /orders',
        prioridade: 'alta',
        comparacao: 'listar-pedidos',
      }),
      finding({
        id: 'PERF-002',
        titulo: 'Busca de produtos consulta o estoque item por item',
        api: 'GET /products',
        comparacao: 'buscar-produtos',
      }),
      finding({
        id: 'PERF-003',
        titulo: 'Envio do pedido pode disputar o estoque',
        api: 'POST /orders/{id}/submit',
      }),
    ],
    sem_recomendacao: [
      {
        api: 'GET /orders/{id}',
        motivo: 'Já busca o pedido e os itens juntos.',
        evidencias: [`${productsFile}:5`],
      },
    ],
    limites: ['Dados fictícios, criados só para testar o relatório.'],
  }
}

/** Record a comparison and its rounds, replacing an earlier one with the same ID. */
export function recordComparison(folder: string, data: Measured): void {
  put(folder, `comparacoes/${data.id}.json`, JSON.stringify(comparison(folder, data)))
}

/** Write a fictitious mission with sources, evidence folder and findings under `root`. */
export function fictitiousMission(root: string): {
  loaded: LoadedPerformanceMission
  findings: string
} {
  const sources = path.join(root, 'fontes')
  const dir = path.join(root, 'evidencias')
  put(sources, serviceFile, service)
  put(sources, productsFile, products)
  put(
    dir,
    'diagnosticos/plano.txt',
    'DADOS FICTÍCIOS\nIndex Scan using idx_item_order on order_item\n  (cost=0.29..8.31 rows=3)\n',
  )
  for (const data of fictitiousMeasured) recordComparison(dir, data)
  put(dir, 'achados.json', JSON.stringify(fictitiousFindings(), null, 2))
  const version = (descricao: string) => ({ descricao, pasta: sources, comando: ['java'] })
  const loaded: LoadedPerformanceMission = {
    mission: {
      produto: 'Loja Exemplo (fictícia)',
      autorizacao: {
        responsavel: 'Teste',
        inicio: '2026-01-01T00:00:00Z',
        fim: '2026-12-31T00:00:00Z',
      },
      pasta_k6: 'k6',
      fontes: [sources],
      api: { endereco: 'http://127.0.0.1:8080', saude: '/health' },
      versoes: {
        original: version('código original, revisão fictícia abc1234'),
        alterada: version('cópia descartável com uma mudança'),
      },
      limites: { requisicoes_por_segundo: 20, minutos: 30, erro_maximo_percentual: 1 },
    },
    file: path.join(root, 'missao.json'),
    dir,
    cwd: root,
    sources: [sources],
  }
  return { loaded, findings: path.join(dir, 'achados.json') }
}

/** Stress the layout: twelve distinct statements and one API on a much smaller scale. */
export function stressComparisons(folder: string): void {
  const edit = (name: string, change: (data: Comparacao) => void) => {
    const file = path.join(folder, `comparacoes/${name}.json`)
    const data = JSON.parse(readFileSync(file, 'utf8')) as Comparacao
    change(data)
    data.veredito = verdictOf(data, { erroMaximoPercentual: 1, metaAlcancada: false })
    writeFileSync(file, JSON.stringify(data))
  }
  edit('listar-pedidos', (data) => {
    for (let index = 1; index <= 10; index += 1)
      data.consultas?.original.push(
        query(`select t.id from tabela_ficticia_${index} t where t.pedido_id = $1`, 1, 0.2),
      )
  })
  const slow = fictitiousMeasured[1]
  if (!slow) return
  recordComparison(folder, { ...slow, before: [7, 7, 7, 7, 7], after: [6, 6, 6, 6, 6] })
}

/** Smallest valid PNG: one pixel. */
export const onePixel = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)

export interface FictitiousScreen {
  id: string
  local: boolean
  version: string | null
  times: number[]
  environment?: string
  images?: { screen: Buffer; network: Buffer }
  /** Written as is, so that broken values can be tested. */
  mark?: unknown
}

/** Write `telas/<id>/tela.json` and its two prints, as the screen command does. */
export function recordScreen(folder: string, screen: FictitiousScreen): void {
  const { id, times } = screen
  const sorted = [...times].sort((left, right) => left - right)
  const middle = sorted[Math.floor(sorted.length / 2)] ?? 0
  const imagens = { tela: `telas/${id}/tela.png`, rede: `telas/${id}/rede.png` }
  const images = screen.images ?? { screen: onePixel, network: onePixel }
  const file = {
    formato: 'performance-tela-v1',
    id,
    nome: 'Pedidos > Lista',
    ambiente: screen.environment ?? 'local',
    local: screen.local,
    versao: screen.version,
    api: 'GET /orders',
    inicio: '2026-01-10T13:00:00Z',
    visitas: times.map((time) => ({
      endereco: 'http://127.0.0.1:5173/pedidos',
      status: 200,
      tempo_ms: time,
    })),
    mediana_ms: middle,
    navegador: 'navegador fictício',
    imagens,
    visita_da_imagem: times.indexOf(middle),
    ...(screen.mark === undefined ? {} : { marca: screen.mark }),
  }
  put(folder, `telas/${id}/tela.json`, JSON.stringify(file))
  writeFileSync(path.join(folder, imagens.tela), images.screen)
  writeFileSync(path.join(folder, imagens.rede), images.network)
}

export const fictitiousUse =
  'A tela Pedidos chama esta API ao abrir e a cada troca de página. A tabela só aparece quando a resposta chega.'

/** Cite screens and the plain-words solution in the proven finding. */
export function withScreens(findings: AchadosFile): AchadosFile {
  const first = findings.achados[0]
  if (!first) return findings
  first.telas = {
    uso: fictitiousUse,
    antes: 'pedidos-antes',
    depois: 'pedidos-depois',
    ambiente_antes: 'pedidos-rls',
  }
  Object.assign(first.solucao, {
    hoje: 'O sistema busca a lista e depois volta ao banco uma vez para cada pedido.',
    muda: 'O sistema passa a buscar os itens de vários pedidos de uma vez.',
    motivo: 'São poucas idas ao banco, em vez de uma para cada pedido.',
    passos: ['Marcar a lista de itens para busca em lote', 'Rodar os testes do projeto'],
  })
  return findings
}

export function recordScreens(folder: string, images?: FictitiousScreen['images']): void {
  const extra = images ? { images } : {}
  const screens: FictitiousScreen[] = [
    { id: 'pedidos-antes', local: true, version: 'original', times: [610, 640, 598] },
    { id: 'pedidos-depois', local: true, version: 'alterada', times: [260, 240, 251] },
    { id: 'pedidos-rls', local: false, version: null, times: [905, 930, 880], environment: 'RLS' },
  ]
  for (const screen of screens) recordScreen(folder, { ...screen, ...extra })
}
