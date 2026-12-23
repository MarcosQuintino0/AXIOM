import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import type {
  Achado,
  AchadosFile,
  Comparacao,
  Consulta,
  Rodada,
} from '../../src/contracts/performance.js'
import type { LoadedPerformanceMission } from '../../src/modules/performance/mission.js'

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

function round(folder: string, id: string, version: string, p99: number): Rodada {
  const round: Rodada = {
    id,
    versao: version,
    inicio: '2026-01-10T12:00:00Z',
    respostas: 1200,
    requisicoes_por_segundo: 20,
    erros_percentual: 0,
    conferencias_percentual: 100,
    descartadas: 0,
    mediana_ms: Math.round(p99 * 0.3),
    p95_ms: Math.round(p99 * 0.6),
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
      'http_req_failed 0%',
      'checks 100%',
      'dropped_iterations 0',
      '',
      'running (1m00.0s), 00/50 VUs, 1200 complete and 0 interrupted iterations',
    ].join('\n'),
  )
  put(folder, round.resumo, `${JSON.stringify(round)}\n`)
  return round
}

interface Measured {
  id: string
  api: string
  before: number[]
  after: number[]
  situacao: Comparacao['veredito']['situacao']
  queries: { before: Consulta[]; after: Consulta[] }
}

function middle(values: number[]): number {
  return [...values].sort((left, right) => left - right)[Math.floor(values.length / 2)] ?? 0
}

function comparison(folder: string, data: Measured): Comparacao {
  const before = middle(data.before)
  const after = middle(data.after)
  return {
    formato: 'performance-comparacao-v1',
    id: data.id,
    teste: `testes/${data.id}.teste.ts`,
    api: data.api,
    medida_principal: 'p99',
    original: 'original',
    alterada: 'alterada',
    estabilidade: { diferenca_percentual: 2.1, limite_percentual: 5, estavel: true },
    pares: data.before.map((value, index) => ({
      ordem: index % 2 ? 'alterada-original' : 'original-alterada',
      original: round(folder, `${data.id}-par${index + 1}-original`, 'original', value),
      alterada: round(
        folder,
        `${data.id}-par${index + 1}-alterada`,
        'alterada',
        data.after[index] ?? 0,
      ),
    })),
    resumo: {
      original_ms: before,
      alterada_ms: after,
      ganho_percentual: ((before - after) / before) * 100,
      ganho_ms: before - after,
      pares_favoraveis: data.before.filter((value, index) => (data.after[index] ?? 0) < value)
        .length,
    },
    equivalencia: { comparadas: 200, iguais: 200, diferencas: [] },
    consultas: { original: data.queries.before, alterada: data.queries.after },
    veredito: {
      situacao: data.situacao,
      motivos: ['Motivo fictício: a mudança venceu em todos os pares'],
    },
    ambiente: { Máquina: 'fictícia, 8 núcleos', Massa: '100 mil pedidos fictícios' },
  }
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

const measured: Measured[] = [
  {
    id: 'listar-pedidos',
    api: 'GET /orders',
    before: [500, 520, 488, 505, 496],
    after: [200, 212, 196, 190, 205],
    situacao: 'comprovado',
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
    situacao: 'promissor',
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
      diff: '--- a/PurchaseOrder.java\n+++ b/PurchaseOrder.java\n@@ -40,3 +40,4 @@\n+  @BatchSize(size = 100)\n   @OneToMany(mappedBy = "order", cascade = CascadeType.ALL, orphanRemoval = true)\n-  private List<OrderItem> items;\n+  private List<OrderItem> items = new ArrayList<>();\n',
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
  for (const data of measured)
    put(dir, `comparacoes/${data.id}.json`, JSON.stringify(comparison(dir, data)))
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
    writeFileSync(file, JSON.stringify(data))
  }
  edit('listar-pedidos', (data) => {
    for (let index = 1; index <= 10; index += 1)
      data.consultas?.original.push(
        query(`select t.id from tabela_ficticia_${index} t where t.pedido_id = $1`, 1, 0.2),
      )
  })
  edit('buscar-produtos', (data) => {
    data.resumo = { ...data.resumo, original_ms: 7, alterada_ms: 6 }
  })
}
