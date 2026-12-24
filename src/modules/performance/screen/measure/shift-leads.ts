import type { TipoDeVisita } from '../../../../contracts/screen-measure.js'
import { routeOf } from '../../shared/routes.js'
import type { Lead } from './lead.js'
import { rows } from './metrics.js'
import { short } from './page-leads.js'
import type { MeasuredVisit } from './round.js'

/** A shift smaller than this is not worth a lead. */
const MIN_SHIFT = 0.02
/** A move this soon after an answer is usually the screen putting it on the page. */
const AFTER_ANSWER_MS = 500

const WHERE: Record<TipoDeVisita, string> = { primeira: '', retorno: 'No retorno, ' }

interface Moved {
  node?: { selector?: string }
  score: number
}

/** The element that moved the most in one visit. */
function movedElement({ run, shifts }: MeasuredVisit): string | undefined {
  const [worst] = rows<Moved>(run.report, 'layout-shifts').sort((a, b) => b.score - a.score)
  return worst?.node?.selector ?? [...shifts].sort((a, b) => b.score - a.score)[0]?.moved
}

/** The data calls answered right before the element moved; which one moved it is not known. */
function answerBefore({ visit, shifts }: MeasuredVisit, element: string): string {
  const last = short(element).split(' > ').at(-1)!
  const own = shifts.filter((item) => short(item.moved).endsWith(last))
  const [moment] = [...(own.length ? own : shifts)].sort((a, b) => b.score - a.score)
  if (moment?.at === undefined) return ''
  const calls = visit.chamadas
    .filter(
      (item) =>
        item.tipo === 'dados' &&
        item.fim_ms !== null &&
        item.fim_ms <= moment.at! &&
        moment.at! - item.fim_ms <= AFTER_ANSWER_MS,
    )
    .sort((a, b) => b.fim_ms! - a.fim_ms!)
  const routes = [...new Set(calls.map((item) => routeOf(item.metodo, item.caminho)))].slice(0, 4)
  if (!routes.length) return ''
  return routes.length === 1
    ? `, depois da resposta de ${routes[0]}`
    : `, depois das respostas de ${routes.join(', ')} (confira no código qual delas insere conteúdo acima)`
}

/** Visits of one kind where only some jumped; a jump in every visit has its own lead. */
function leadOf(visits: readonly MeasuredVisit[], kind: TipoDeVisita): Lead[] {
  const own = visits.filter(
    (item) => item.visit.tipo === kind && item.visit.medidas.tela_pulando !== null,
  )
  const score = (item: MeasuredVisit) => item.visit.medidas.tela_pulando!
  const worst = [...own].sort((a, b) => score(b) - score(a))[0]
  if (!worst || score(worst) < MIN_SHIFT) return []
  const jumped = own.filter((item) => score(item) >= score(worst) / 2).length
  if (jumped === own.length) return []
  const element = movedElement(worst)
  const what = element
    ? `: ${short(element)} muda de lugar${answerBefore(worst, element)}`
    : ', sem elemento identificado'
  const start = `${WHERE[kind]}${WHERE[kind] ? 'a' : 'A'} tela pula em ${jumped} de ${own.length} visitas`
  return [
    {
      impact: Math.round(score(worst) * 2000),
      text: `${start} (${score(worst).toLocaleString('pt-BR', { maximumFractionDigits: 3 })})${what}.`,
    },
  ]
}

/** Layout shifts that happen only in part of the visits, which a typical visit can hide. */
export function intermittentShifts(visits: readonly MeasuredVisit[]): Lead[] {
  const first = leadOf(visits, 'primeira')
  return first.length ? first : leadOf(visits, 'retorno')
}
