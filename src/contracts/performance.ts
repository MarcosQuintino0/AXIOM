/** Mission file that authorizes and describes one performance analysis. Field names are user facing. */
export interface PerformanceMission {
  produto: string
  autorizacao: { responsavel: string; inicio: string; fim: string }
  /** Folder chosen by the user for the k6 project. There is no default. */
  pasta_k6: string
  /** Explicit confirmation needed when `pasta_k6` is inside one of the sources. */
  pasta_k6_dentro_do_produto?: boolean
  /** Read-only product sources. */
  fontes: string[]
  openapi?: string
  automacao?: string
  api: {
    endereco: string
    saude: string
    /** Status that also means healthy, for a system without a public route, such as 401. */
    saude_status?: number
  }
  /** Non-secret variables handed to k6. */
  ambiente_k6?: Record<string, string>
  /** Names of environment variables whose values are read from the process and never written. */
  segredos_k6?: string[]
  banco?: { tipo: 'postgresql'; conteiner: string; base: string; usuario: string }
  versoes: Record<string, PerformanceVersion>
  /** Command that returns the data to the starting state, as an argument list without a shell. */
  restaurar?: string[]
  limites: { requisicoes_por_segundo: number; minutos: number; erro_maximo_percentual: number }
  /**
   * Places where a screen may be opened to register its network time, by name (such as "RLS").
   * Only single, read-only visits: load never leaves the local address of `api`.
   */
  telas?: Record<string, AmbienteDeTela>
  /** Frontend versions that `medir-tela` starts. */
  frontend?: BlocoDeFrontend
}

export interface BlocoDeFrontend {
  /** Name of a local entry of `telas`: where the screen is served and what it may write. */
  ambiente: string
  versoes: Record<string, PerformanceVersion>
}

/**
 * What the screen commands need from the same mission file. The API blocks are only required
 * when a backend version is started with the screen.
 */
export interface MissaoDeTela extends Pick<
  PerformanceMission,
  'produto' | 'autorizacao' | 'fontes' | 'telas' | 'restaurar' | 'segredos_k6' | 'banco'
> {
  frontend: BlocoDeFrontend
  api?: PerformanceMission['api']
  versoes: Record<string, PerformanceVersion>
}

export interface AmbienteDeTela {
  /** Origin of the frontend, such as http://127.0.0.1:5173. */
  endereco: string
  /** Required when the address is not local: who allowed the visit. */
  autorizado_por?: string
  /** Writes the visit needs, such as "POST /api/auth/login". Every other write is blocked. */
  permitir?: string[]
}

/** Written by `qa performance tela`: a screen opened in a real browser. */
export interface Tela {
  formato: 'performance-tela-v1'
  id: string
  /** Name a person recognizes, such as "Pedidos > Lista". */
  nome: string
  /** Name of the environment in the mission. */
  ambiente: string
  local: boolean
  /** Version running behind a local screen; null when the environment is not local. */
  versao: string | null
  api: string
  inicio: string
  /** One entry per visit, in order. */
  visitas: { endereco: string; status: number; tempo_ms: number }[]
  mediana_ms: number
  navegador: string
  /** Paths relative to the evidence folder: the screen and the Network panel of the same visit. */
  imagens: { tela: string; rede: string }
  /** Visit shown in the images, with the median time. Index of `visitas`. */
  visita_da_imagem: number
  /**
   * Where the time of the measured call is written in the Network picture, in pixels of that
   * image. Absent when the row could not be identified for sure; it is never estimated.
   */
  marca?: { x: number; y: number; largura: number; altura: number }
}

/** One runnable version of the backend. Changed versions must live in a disposable copy. */
export interface PerformanceVersion {
  descricao: string
  pasta: string
  comando: string[]
  ambiente?: Record<string, string>
}

/** Metrics of one k6 run. Absent measurements stay null and are never replaced by zero. */
export interface Rodada {
  id: string
  /** Test script that was run; absent in records saved before it was kept. */
  teste?: string
  versao: string
  inicio: string
  respostas: number
  requisicoes_por_segundo: number
  erros_percentual: number
  conferencias_percentual: number | null
  descartadas: number
  /** Time of the warm-up call of a quick proof, which shows whether only the repetition got faster. */
  primeira_ms?: number
  mediana_ms: number
  p95_ms: number
  p99_ms: number
  maximo_ms: number
  /** Paths relative to the mission evidence folder. */
  log: string
  resumo: string
}

export interface Par {
  ordem: 'original-alterada' | 'alterada-original'
  original: Rodada
  alterada: Rodada
}

/** `mediana` decides only the quick proof, whose few calls say nothing about the slowest ones. */
export const medidas = ['p99', 'p95', 'mediana'] as const
export type Medida = (typeof medidas)[number]

export const situacoes = ['comprovado', 'promissor', 'inconclusivo', 'descartado'] as const
export type Situacao = (typeof situacoes)[number]

export interface Consulta {
  sql: string
  chamadas_por_requisicao: number
  tempo_medio_ms: number
  linhas_por_requisicao: number
}

export interface Equivalencia {
  comparadas: number
  iguais: number
  diferencas: { requisicao: string; caminho: string; original: string; alterada: string }[]
  /**
   * Compared requests of the API under test that answered 2xx in both versions. Only these
   * support a verdict; the other routes are controls. Absent means none is recorded.
   */
  da_api?: number
  /** Every request compared, in order, for the reader to judge the coverage. */
  requisicoes?: string[]
}

/** Result written by `qa performance comparar`. Every number in reports comes from here. */
export interface Comparacao {
  formato: 'performance-comparacao-v1'
  id: string
  teste: string
  api: string
  medida_principal: Medida
  original: string
  alterada: string
  estabilidade: { diferenca_percentual: number; limite_percentual: number; estavel: boolean } | null
  pares: Par[]
  resumo: {
    original_ms: number
    alterada_ms: number
    ganho_percentual: number
    ganho_ms: number
    pares_favoraveis: number
  }
  equivalencia: Equivalencia | null
  consultas: { original: Consulta[]; alterada: Consulta[] } | null
  veredito: { situacao: Situacao; motivos: string[] }
  /** Total queries per request of the API under test, one entry for each request diagnosed. */
  consultas_totais?: { original: number[]; alterada: number[] }
  /**
   * Queries of the heaviest read when each address is called for the first time. The other
   * counts repeat the same call, so a cache in the backend would hide its queries.
   */
  consultas_na_primeira_chamada?: { original: number; alterada: number }
  /** Database time per call of the request that costs the original the most in the database. */
  tempo_no_banco?: { requisicao: string; original_ms: number; alterada_ms: number }
  /** A POST, PUT, PATCH or DELETE declared as a read, whose statements wrote nothing. */
  leitura_conferida?: boolean
  /** Every original round missed a latency target of k6 and every changed round met them. */
  meta_alcancada?: boolean
  /**
   * Diff between the folders of the two measured versions, generated by the CLI. `arquivo` is
   * relative to the mission evidence folder and `sha256` is the digest of its content.
   */
  mudanca?: { arquivo: string; sha256: string }
  ambiente: Record<string, string>
}

export const impactos = [
  'impacto-confirmado',
  'possivel-impacto',
  'nenhum-impacto-encontrado',
  'nao-verificado',
] as const
export type Impacto = (typeof impactos)[number]

/**
 * Evidence cited by a finding.
 * `codigo` is checked against the sources: `trecho` must exist at `linha` of `arquivo`.
 * `busca` states a text search and its hits, and the validator repeats it.
 * `arquivo` points to a file in the mission evidence folder.
 */
export type Evidencia =
  | { id: string; tipo: 'codigo'; mostra: string; arquivo: string; linha: number; trecho: string }
  | { id: string; tipo: 'busca'; mostra: string; texto: string; ocorrencias: string[] }
  | { id: string; tipo: 'arquivo'; mostra: string; arquivo: string }

export interface Risco {
  alvo: string
  descricao: string
  situacao: Impacto
  /** Evidence IDs, always required: an open risk cites what was read without an answer. */
  evidencias: string[]
  /** Short answer, such as "não deve aumentar". Required when the risk is answered. */
  conclusao?: string
  /** Why the source does not answer. Required for `nao-verificado`. */
  motivo?: string
  /** What only the developer can answer. Required for an open risk. */
  pergunta?: string
}

/** Finding written by the agent. It carries text and references, never measured numbers. */
export interface Achado {
  id: string
  titulo: string
  api: string
  /** Name a person recognizes, such as "Relatório de comissões". */
  nome?: string
  prioridade: 'alta' | 'media' | 'baixa'
  /** Comparison ID. Without it the finding stays a hypothesis and cannot become a ticket. */
  comparacao?: string
  explicacao: string
  causa: { texto: string; evidencias: string[] }
  solucao: {
    texto: string
    alternativa: string
    /** What the code does today, in plain words. */
    hoje?: string
    /** What changes. */
    muda?: string
    /** Why the change is faster. */
    motivo?: string
    /** Care when applying, only when the diff does not show it. */
    passos?: string[]
  }
  riscos: Risco[]
  evidencias: Evidencia[]
  condicoes: string
  /** Limits of the test, for QA to follow. They stay in the dashboard, out of the ticket. */
  nao_verificado: string[]
  desfazer: string
  /** Screens that use the API. IDs of `telas/<id>/tela.json`. */
  telas?: {
    /** Where the user meets the API, in one or two sentences, from the frontend code. */
    uso: string
    antes?: string
    depois?: string
    /** Same screen in the shared test environment, before and after the change is deployed. */
    ambiente_antes?: string
    ambiente_depois?: string
  }
}

export interface AchadosFile {
  formato: 'performance-achados-v1'
  achados: Achado[]
  /** APIs analysed without a recommendation, with the reason. */
  sem_recomendacao: { api: string; nome?: string; motivo: string; evidencias: string[] }[]
  /** ID of the comparison that measured all the changes together. */
  conjunto?: string
  /** Comparisons of a version that was later corrected: still listed, and marked as replaced. */
  substituidas?: { comparacao: string; motivo: string }[]
  limites: string[]
}
