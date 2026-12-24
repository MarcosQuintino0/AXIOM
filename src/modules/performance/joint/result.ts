import type { Braco, ComparacaoConjunta } from '../../../contracts/screen-joint.js'
import { bracos } from '../../../contracts/screen-joint.js'
import type {
  DivisaoDoTempo,
  TipoDeVisita,
  VisitaMedida,
} from '../../../contracts/screen-measure.js'
import type { Arms } from '../screen/compare/measures.js'
import { stabilityOf } from '../screen/compare/verdict.js'
import { medianSplit } from '../screen/measure/metrics.js'
import { newLoadOf } from './load.js'
import { type JointBlock, jointLines } from './measures.js'
import { judgeJoint, summarizeJoint } from './verdict.js'

const KINDS: readonly TipoDeVisita[] = ['primeira', 'retorno']

/** Visits of every round of each arm, as saved on disk. */
export type ArmVisits = Record<Braco, readonly VisitaMedida[]>

export interface Measured {
  blocos: readonly JointBlock[]
  stability: Arms
  visits: ArmVisits
}

type Recorded = Pick<
  ComparacaoConjunta,
  'medida_principal' | 'visita_principal' | 'comportamento' | 'comportamento_so_api'
> & { tela_depende_da_api?: boolean }

function splitOf(visits: readonly VisitaMedida[], kind: TipoDeVisita): DivisaoDoTempo | null {
  const splits = visits.filter((visit) => visit.tipo === kind).map((visit) => visit.divisao)
  return splits[medianSplit(splits)] ?? null
}

const splits = (visits: ArmVisits) =>
  // type rationale: the entries cover every arm of bracos and both kinds of visit.
  Object.fromEntries(
    bracos.map((arm) => [
      arm,
      Object.fromEntries(KINDS.map((kind) => [kind, splitOf(visits[arm], kind)])),
    ]),
  ) as ComparacaoConjunta['divisao']

type Computed = Pick<
  ComparacaoConjunta,
  | 'estabilidade'
  | 'medidas'
  | 'resumo'
  | 'divisao'
  | 'veredito'
  | 'api_precisa_de_nova_carga'
  | 'motivo_da_nova_carga'
  | 'rotas_para_nova_carga'
>

/** Everything the file states that follows from the measured rounds. The report recomputes it. */
export function computeJoint(recorded: Recorded, measured: Measured): Computed {
  const { blocos, stability, visits } = measured
  const deciding = { medida: recorded.medida_principal, visita: recorded.visita_principal }
  const estabilidade = stabilityOf(stability, deciding)
  return {
    estabilidade,
    medidas: {
      primeira: jointLines(stability, blocos, 'primeira'),
      retorno: jointLines(stability, blocos, 'retorno'),
    },
    resumo: summarizeJoint(blocos, deciding),
    divisao: splits(visits),
    veredito: judgeJoint({
      ...deciding,
      blocos,
      stabilityArms: stability,
      estabilidade,
      comportamento: recorded.comportamento,
      comportamento_so_api: recorded.comportamento_so_api,
      tela_depende_da_api: recorded.tela_depende_da_api,
    }),
    // Either screen arm that asks more of the server makes a new load test necessary.
    ...newLoadOf(visits.A, [...visits.C, ...visits.D]),
  }
}
