import type {
  DivisaoDoTempo,
  MapaDaTela,
  MedidaDeTela,
  TipoDeVisita,
  VisitaMedida,
} from '../../../../contracts/screen-measure.js'
import { maxConcurrent } from './calls.js'
import { medianMetrics, medianSplit } from './metrics.js'
import type { MeasuredVisit } from './round.js'

/** Shown when a screen brings data and the mission does not say from which backend. */
export const UNKNOWN_BACKEND =
  'A tela busca dados e a missão não declara "api": a ferramenta não conferiu qual servidor respondeu. Confirme que ele é local.'

const KINDS: readonly TipoDeVisita[] = ['primeira', 'retorno']

const ofKind = (visits: readonly VisitaMedida[], kind: TipoDeVisita) =>
  visits.filter((visit) => visit.tipo === kind)

/** Visit of a kind whose data time is the median one. */
export function typicalVisit(visits: readonly MeasuredVisit[], kind: TipoDeVisita): MeasuredVisit {
  const chosen = visits.filter((item) => item.visit.tipo === kind)
  return chosen[medianSplit(chosen.map((item) => item.visit.divisao))]!
}

type Summary = Pick<MedidaDeTela, 'visitas' | 'mediana' | 'divisao_mediana' | 'mapa' | 'avisos'>

function warnings(mapa: MapaDaTela): string[] {
  const failed = mapa.chamadas.filter((call) => call.status !== null && call.status >= 400)
  return failed.length
    ? [`${failed.length} chamada(s) responderam com erro (status ${failed[0]!.status})`]
    : []
}

/** Medians of the visits of each kind and the map of the typical first visit. */
export function summarize(measured: readonly MeasuredVisit[]): Summary {
  const visitas = measured.map((item) => item.visit)
  const by = <T>(make: (kind: TipoDeVisita) => T) =>
    // type rationale: KINDS lists every TipoDeVisita, so the record is complete.
    Object.fromEntries(KINDS.map((kind) => [kind, make(kind)])) as Record<TipoDeVisita, T>
  const typical = typicalVisit(measured, 'primeira').visit
  const mapa: MapaDaTela = {
    visita: typical.numero,
    chamadas: typical.chamadas,
    simultaneas_no_maximo: maxConcurrent(typical.chamadas),
  }
  return {
    visitas,
    mediana: by((kind) => medianMetrics(ofKind(visitas, kind).map((visit) => visit.medidas))),
    divisao_mediana: by<DivisaoDoTempo | null>(
      (kind) => typicalVisit(measured, kind).visit.divisao,
    ),
    mapa,
    avisos: warnings(mapa),
  }
}
