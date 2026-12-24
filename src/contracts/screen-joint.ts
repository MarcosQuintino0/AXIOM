import type { ComparacaoDeTela, MedidaQueDecide, RodadaDeTela } from './screen-compare.js'
import type { DivisaoDoTempo, PerfilDeTela, TipoDeVisita } from './screen-measure.js'

/** A original, B only the API changed, C only the screen changed, D both changed. */
export const bracos = ['A', 'B', 'C', 'D'] as const
export type Braco = (typeof bracos)[number]

/** One round of each arm, in the order they ran. */
export type BlocoConjunto = { ordem: Braco[] } & Record<Braco, RodadaDeTela>

/** One measure in the four arms. Gains are the original minus the arm, in the unit of the measure. */
export interface LinhaConjunta {
  A: number | null
  B: number | null
  C: number | null
  D: number | null
  ganho_ate_B: number | null
  ganho_ate_C: number | null
  ganho_ate_D: number | null
  /** Difference of the original against itself. */
  oscilacao: number | null
}

export interface GanhoDoBraco {
  ganho: number
  ganho_percentual: number
  /** Blocks in which the arm was better than the original. */
  pares_favoraveis: number
}

export interface ResumoConjunto {
  /** Median of the deciding measure in each arm. */
  A: number
  B: number
  C: number
  D: number
  so_api: GanhoDoBraco
  so_tela: GanhoDoBraco
  /** The only total: the original against both changes. Never a sum of the other two. */
  juntas: GanhoDoBraco
}

/** Written by `qa performance comparar-conjunto`. Every number in the reports comes from here. */
export interface ComparacaoConjunta {
  formato: 'performance-comparacao-conjunto-v1'
  id: string
  nome: string
  caminho: string
  perfil: PerfilDeTela
  versoes: {
    api: { original: string; alterada: string }
    tela: { original: string; alterada: string }
  }
  medida_principal: MedidaQueDecide
  visita_principal: TipoDeVisita
  estabilidade: ComparacaoDeTela['estabilidade']
  blocos: BlocoConjunto[]
  medidas: Record<TipoDeVisita, Record<string, LinhaConjunta>>
  resumo: ResumoConjunto
  /** Time split of a typical visit of each arm, until the data was on screen. */
  divisao: Record<Braco, Record<TipoDeVisita, DivisaoDoTempo | null>>
  /** Original against both changes. */
  comportamento: ComparacaoDeTela['comportamento']
  /** Original against only the API change. */
  comportamento_so_api: ComparacaoDeTela['comportamento']
  /** The screen change makes the API receive more calls, so it needs a new load test. */
  api_precisa_de_nova_carga: boolean
  motivo_da_nova_carga: string | null
  /** Routes to test again, as "GET /caminho/{id}". */
  rotas_para_nova_carga: string[]
  mudancas: {
    api: { arquivo: string; sha256: string }
    tela: { arquivo: string; sha256: string }
  }
  veredito: ComparacaoDeTela['veredito']
  ambiente: Record<string, string>
}

/** Blocks without C: the changed screen calls a route that the original API does not have. */
export type BlocoDependente = Omit<BlocoConjunto, 'C'>

/**
 * Written by `comparar-conjunto --tela-depende-da-api`. There is no "only the screen" situation:
 * the two parts must be published together, or the API first. `medidas` keeps C as null.
 */
export interface ComparacaoConjuntaDependente extends Omit<
  ComparacaoConjunta,
  'formato' | 'blocos' | 'resumo' | 'divisao'
> {
  formato: 'performance-comparacao-conjunto-dependente-v1'
  tela_depende_da_api: true
  blocos: BlocoDependente[]
  resumo: Omit<ResumoConjunto, 'C' | 'so_tela'>
  divisao: Omit<ComparacaoConjunta['divisao'], 'C'>
}
