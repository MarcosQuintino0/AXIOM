/** Records written by `qa performance medir-tela`. Field names are user facing. */

export type PerfilDeTela = 'computador' | 'celular'

/** First visit (empty browser cache) or return visit (warm cache), login kept in both. */
export type TipoDeVisita = 'primeira' | 'retorno'

export interface PesoPorTipo {
  documento: number
  script: number
  estilo: number
  imagem: number
  fonte: number
  dados: number
  outros: number
  total: number
}

/** Numbers of one visit. A value the browser did not report stays null, never zero. */
export interface MedidasDeVisita {
  conteudo_principal_ms: number | null
  dados_prontos_ms: number | null
  primeira_pintura_ms: number | null
  tela_travada_ms: number | null
  tela_pulando: number | null
  bytes: PesoPorTipo
  requisicoes: number
}

/** Parts of the time until the data was on screen. The four add up to `total_ms`. */
export interface DivisaoDoTempo {
  total_ms: number
  esperando_servidor_ms: number
  baixando_arquivos_ms: number
  executando_e_desenhando_ms: number
  outro_ms: number
}

/** One call that brings data: the document and every XHR or fetch. */
export interface ChamadaDaTela {
  metodo: string
  caminho: string
  consulta: string
  tipo: 'documento' | 'dados'
  inicio_ms: number
  fim_ms: number | null
  status: number | null
  /** The connection broke: no answer, or an answer cut in the middle. Never a cancelled call. */
  falhou?: true | undefined
  bytes: number
  /** How many calls of the visit have this same method, path and query. */
  vezes: number
  /** Call that ended right before this one started: a possible queue. */
  depois_de: string | null
}

export interface VisitaMedida {
  tipo: TipoDeVisita
  numero: number
  url: string
  medidas: MedidasDeVisita
  divisao: DivisaoDoTempo | null
  chamadas: ChamadaDaTela[]
}

export interface MapaDaTela {
  /** Visit the map comes from: the first visit with the median data time. */
  visita: number
  chamadas: ChamadaDaTela[]
  simultaneas_no_maximo: number
}

export interface CondicoesDeRede {
  largura: number
  altura: number
  atraso_por_pedido_ms: number
  download_kbps: number
  upload_kbps: number
  processador_vezes_mais_lento: number
}

export interface MedidaDeTela {
  formato: 'performance-medida-tela-v1'
  id: string
  nome: string
  ambiente: string
  versao: string
  versao_api: string | null
  perfil: PerfilDeTela
  condicoes: CondicoesDeRede
  inicio: string
  navegador: string
  visitas: VisitaMedida[]
  mediana: Record<TipoDeVisita, MedidasDeVisita>
  divisao_mediana: Record<TipoDeVisita, DivisaoDoTempo | null>
  mapa: MapaDaTela
  /** Requests the browser guard refused, without query. */
  bloqueadas: string[]
  avisos: string[]
}
