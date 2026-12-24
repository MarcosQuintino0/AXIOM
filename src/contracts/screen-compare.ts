import type { MedidasDeVisita, PerfilDeTela, TipoDeVisita } from './screen-measure.js'

/** Measures that can decide a screen comparison. Weight and request counts only support it. */
export const medidasDeTela = [
  'dados-prontos',
  'conteudo-principal',
  'tela-travada',
  'tela-pulando',
] as const
export type MedidaQueDecide = (typeof medidasDeTela)[number]

/** One thing that differs between the two versions in the same situation. */
export interface DiferencaDeTela {
  /** Situation, such as "abertura", "conferir: abre o gráfico" or "estado: API com erro". */
  situacao: string
  janela: 'computador' | 'estreita'
  tipo: 'texto-ou-controle' | 'console' | 'chamadas' | 'imagem'
  original: string
  alterada: string
}

/** How many data calls one version made in a situation and how many ran at once. */
export interface ContagemDeChamadas {
  total: number
  simultaneas: number
}

/** What the user sees and what the screen asks the server, compared outside the measured time. */
export interface ComportamentoDeTela {
  /** Situations compared, in order, without the window. */
  situacoes: string[]
  /**
   * True when the script had at least one item in `conferir` and one in `estados`; `estados` is
   * not needed when the screen makes no data call.
   */
  roteiro_completo: boolean
  /** The tool saw no data call in any reading, so there is no answer to simulate. */
  sem_chamadas_de_dados?: boolean
  /** False when the original itself did not read the same way: nothing can be concluded. */
  leitura_confiavel: boolean
  /** Why the reading cannot be trusted, in Portuguese; empty when it can. */
  problemas: string[]
  /** Differences that refuse the change: text, control, console error or undeclared calls. */
  reprovam: DiferencaDeTela[]
  /** Calls that changed exactly as the script declared in `chamadas_esperadas`. */
  declaradas: DiferencaDeTela[]
  /** Picture differences, for a person to look at. Paths are relative to the evidence folder. */
  imagens: { situacao: string; janela: string; pixels_percentual: number; arquivo: string }[]
  /** Parts that change by themselves (two readings of the original differ) and were left out. */
  instaveis: string[]
  /** The change alters how many, which or how many simultaneous calls the API receives. */
  chamadas_mudaram: boolean
  /** Calls of every situation and window; the original is the larger of its two readings. */
  chamadas_por_situacao: {
    situacao: string
    janela: DiferencaDeTela['janela']
    original: ContagemDeChamadas
    alterada: ContagemDeChamadas
  }[]
}

/** Median of the visits of one round of one version. */
export interface RodadaDeTela {
  versao: string
  inicio: string
  medidas: Record<TipoDeVisita, MedidasDeVisita>
  /** Folder with the raw visits, relative to the evidence folder. */
  pasta: string
  /** Data routes that answered with an error in some visit; absent when none did. */
  falhas?: string[] | undefined
}

export interface ParDeTela {
  ordem: 'original-alterada' | 'alterada-original'
  original: RodadaDeTela
  alterada: RodadaDeTela
}

export interface LinhaDeMedida {
  original: number | null
  alterada: number | null
  ganho_percentual: number | null
  /** Difference of the original against itself, in the unit of the measure. */
  oscilacao: number | null
  /**
   * The change passed the noise and repeated in the pairs. Absent in older files, which means not
   * confirmed for a measure that does not decide.
   */
  confirmada?: boolean
}

/** Written by `qa performance comparar-tela`. Every number in the reports comes from here. */
export interface ComparacaoDeTela {
  formato: 'performance-comparacao-tela-v1'
  id: string
  nome: string
  caminho: string
  perfil: PerfilDeTela
  original: string
  alterada: string
  versao_api: string | null
  /** Chosen before the first round. */
  medida_principal: MedidaQueDecide
  visita_principal: TipoDeVisita
  estabilidade: { diferenca_percentual: number; limite_percentual: number; estavel: boolean }
  pares: ParDeTela[]
  resumo: {
    original: number
    alterada: number
    ganho_percentual: number
    ganho: number
    pares_favoraveis: number
  }
  /** Every measure, by kind of visit, for the reader to see what else changed. */
  medidas: Record<
    TipoDeVisita,
    Partial<Record<keyof MedidasDeVisita | 'bytes_total' | 'bytes_script', LinhaDeMedida>>
  >
  comportamento: ComportamentoDeTela | null
  mudanca: { arquivo: string; sha256: string }
  veredito: {
    situacao: 'comprovado' | 'promissor' | 'inconclusivo' | 'descartado'
    motivos: string[]
  }
  ambiente: Record<string, string>
}

/**
 * Written by `qa performance comparar-tela --ensaio`: one round of each version, to decide whether
 * the full proof is worth its time. It proves nothing and never becomes a ticket.
 */
export interface EnsaioDeTela {
  formato: 'performance-ensaio-tela-v1'
  id: string
  nome: string
  original: string
  alterada: string
  medida_principal: MedidaQueDecide
  visita_principal: TipoDeVisita
  comportamento: ComportamentoDeTela
  /** Deciding measure in the single round of each version; null when not measured. */
  valores: { original: number | null; alterada: number | null }
  conclusao: 'vale-a-prova-completa' | 'nao-vale'
  motivos: string[]
}
