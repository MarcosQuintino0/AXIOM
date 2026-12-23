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
  api: { endereco: string; saude: string }
  /** Non-secret variables handed to k6. */
  ambiente_k6?: Record<string, string>
  /** Names of environment variables whose values are read from the process and never written. */
  segredos_k6?: string[]
  banco?: { tipo: 'postgresql'; conteiner: string; base: string; usuario: string }
  versoes: Record<string, PerformanceVersion>
  /** Command that returns the data to the starting state, as an argument list without a shell. */
  restaurar?: string[]
  limites: { requisicoes_por_segundo: number; minutos: number; erro_maximo_percentual: number }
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
  versao: string
  inicio: string
  respostas: number
  requisicoes_por_segundo: number
  erros_percentual: number
  conferencias_percentual: number | null
  descartadas: number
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

export const medidas = ['p99', 'p95'] as const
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
  /** Evidence IDs. Required except for `nao-verificado`, which requires `motivo`. */
  evidencias: string[]
  motivo?: string
}

/** Finding written by the agent. It carries text and references, never measured numbers. */
export interface Achado {
  id: string
  titulo: string
  api: string
  prioridade: 'alta' | 'media' | 'baixa'
  /** Comparison ID. Without it the finding stays a hypothesis and cannot become a ticket. */
  comparacao?: string
  explicacao: string
  causa: { texto: string; evidencias: string[] }
  solucao: { texto: string; diff?: string; alternativa: string }
  riscos: Risco[]
  evidencias: Evidencia[]
  condicoes: string
  nao_verificado: string[]
  reproduzir: string[]
  criterios_de_aceite: string[]
  desfazer: string
}

export interface AchadosFile {
  formato: 'performance-achados-v1'
  achados: Achado[]
  /** APIs analysed without a recommendation, with the reason. */
  sem_recomendacao: { api: string; motivo: string; evidencias: string[] }[]
  limites: string[]
}
