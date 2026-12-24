import type { Achado, AchadosFile } from './performance.js'

/** When the related correction must be published, seen from the finding that cites it. */
export const ordensDePublicacao = ['antes', 'depois', 'qualquer'] as const
export type OrdemDePublicacao = (typeof ordensDePublicacao)[number]

export interface ChamadoRelacionado {
  /** ID of another finding of the same file, of the screen or of the API, that has a ticket. */
  achado: string
  /** `antes`: publish that one before this one. `depois`: after. `qualquer`: independent. */
  ordem: OrdemDePublicacao
}

/** A change in the backend that the screen correction also needs. */
export interface MudancaNoServidor {
  /** Version of the mission, in `versoes`, that has the server change. Its diff is computed. */
  versao: string
  /** What changes in the server, in plain words. */
  muda: string
  /** When the server is published, seen from the screen change: `antes` publishes it first. */
  ordem: OrdemDePublicacao
}

/**
 * Screen finding written by the agent, listed in `achados_de_tela` of the findings file. It carries
 * text and references only: every measured number is written by the CLI from
 * `comparacoes-de-tela/<comparacao>.json`.
 */
export interface AchadoDeTela extends Pick<
  Achado,
  | 'id'
  | 'prioridade'
  | 'causa'
  | 'riscos'
  | 'evidencias'
  | 'condicoes'
  | 'nao_verificado'
  | 'desfazer'
> {
  /** What the user does, such as "Abrir o extrato do cliente". The title adds the measured time. */
  acao: string
  /** Short name of the screen, such as "Extrato do cliente". */
  tela: string
  /** Comparison ID in `comparacoes-de-tela/`. */
  comparacao: string
  /** What the user sees, in plain words and without numbers of measurements. */
  explicacao: string
  solucao: {
    hoje: string
    muda: string
    motivo?: string
    passos?: string[]
  }
  /** Pictures of the screen, as paths inside the mission evidence folder. */
  imagens?: { antes: string; depois: string }
  relacionados?: ChamadoRelacionado[]
  /** Server change delivered in the same ticket. Measured with `--versao-api` or the whole screen. */
  servidor?: MudancaNoServidor
  /**
   * API comparisons in `comparacoes/` made with the number of calls the changed screen makes.
   * Required when the change asks more of the server.
   */
  comparacao_api?: string[]
}

/** One whole screen measurement shown in the report, from `comparacoes-conjuntas/`. */
export interface TelaInteira {
  comparacao: string
  /** ID of the screen finding whose change is the screen side. */
  tela: string
  /** ID of the API finding whose change is the API side. */
  api?: string
}

/** The findings file when it also, or only, brings screen findings. */
export type ArquivoDeAchados = AchadosFile & {
  achados_de_tela?: AchadoDeTela[]
  telas_inteiras?: TelaInteira[]
}
