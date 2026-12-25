import type { Comparacao, Impacto, Risco } from '../../../contracts/performance.js'
import { MIN_GAIN_PERCENT, requiredGain } from '../api/verdict.js'
import { count, ms, notMeasured, percent } from './format.js'
import type { ReportFinding, ReportModel, Status } from './model.js'
import { measureName, measurePair, toldMeasure, toldPair } from './numbers.js'

export const priorityNames = { alta: 'alta', media: 'média', baixa: 'baixa' } as const

export const statusNames: Record<Status, string> = {
  comprovado: 'Comprovado',
  promissor: 'Promissor',
  inconclusivo: 'Inconclusivo',
  descartado: 'Descartado',
  hipotese: 'Hipótese',
}

export const impactNames: Record<Impacto, string> = {
  'impacto-confirmado': 'Impacto confirmado',
  'possivel-impacto': 'Pode afetar',
  'nenhum-impacto-encontrado': 'Nada encontrado',
  'nao-verificado': 'Falta uma resposta',
}

/** True when the developer still has to decide something about the risk. */
export const isOpen = (impact: Impacto): boolean => impact !== 'nenhum-impacto-encontrado'

/** Conclusion, reason and question of a risk, in this order. */
export function riskText({ conclusao, descricao, motivo, pergunta }: Risco): string {
  const ended = (text: string) => (/[.!?]$/.test(text.trim()) ? text.trim() : `${text.trim()}.`)
  return [conclusao, descricao, motivo, pergunta]
    .flatMap((text) => (text ? [ended(text)] : []))
    .map((text) => text.replace(/^\p{Ll}/u, (letter) => letter.toUpperCase()))
    .join(' ')
}

const times = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 })

const percentChange = (before: number, after: number) =>
  percent((Math.abs(before - after) / before) * 100)

/**
 * "4,9 vezes mais rápido", a percentage when the ratio is small, or that nothing changed.
 * `gender` agrees with the noun: "a" for an API, "o" for the system.
 */
export function speedText(before: number, after: number, gender: 'a' | 'o'): string {
  if (!(before > 0 && after > 0)) return notMeasured
  const ratio = before / after
  const change = percentChange(before, after)
  if (change === '0%') return 'Sem diferença'
  if (ratio < 1) return `${change} mais lent${gender}`
  return `${ratio < 1.5 ? change : `${times.format(ratio)} vezes`} mais rápid${gender}`
}

/**
 * True when a proven gain also shows at p95. If p99 decided, a p95 that moved less than the
 * smallest accepted gain may be noise and is not called faster.
 */
export function fasterAtP95(comparison: Comparacao): boolean {
  const { before, after } = toldPair(comparison)
  if (!(after > 0 && before > after)) return false
  const least = comparison.medida_principal === toldMeasure(comparison) ? 0 : MIN_GAIN_PERCENT
  return ((before - after) / before) * 100 >= least
}

/** What happened to p95 when the gain is only in the slower calls. */
function p95Aside(before: number, after: number): string {
  const change = percentChange(before, after)
  if (change === '0%') return 'não mudou'
  return after > before ? 'piorou' : `a melhora foi só de ${change}`
}

/**
 * Result of a proven change. It is told at p95, the number the dashboard shows; when the gain is
 * only in the slower calls, it says so and what happened to p95.
 */
export function provenText(comparison: Comparacao, gender: 'a' | 'o'): string {
  const p95 = toldPair(comparison)
  if (fasterAtP95(comparison)) return speedText(p95.before, p95.after, gender)
  const p99 = measurePair(comparison, 'p99')
  return `Ganho comprovado nas chamadas mais lentas (p99): de ${ms(p99.before)} para ${ms(p99.after)}. No p95 ${p95Aside(p95.before, p95.after)}`
}

/** What the comparison of all the changes together supports saying. */
export function wholeVerdict(comparison: Comparacao): string {
  const status = comparison.veredito.situacao
  if (status === 'comprovado') return provenText(comparison, 'o')
  const { before, after } = toldPair(comparison)
  const slower = after > before ? `, ${speedText(before, after, 'o')}` : ''
  return `Sem ganho comprovado (${statusNames[status].toLowerCase()})${slower}`
}

export const nextActions: Record<Status, string> = {
  comprovado: 'Avaliar o chamado',
  promissor: 'Acompanhar; não abre chamado',
  inconclusivo: 'Repetir a medição',
  descartado: 'Não aplicar',
  hipotese: 'Medir antes de recomendar',
}

/** One sentence with the measured result of a finding, or why there is none. */
export function resultSentence(finding: ReportFinding): string {
  const { comparacao, situacao } = finding
  if (!comparacao) return 'Ainda não houve comparação de antes e depois; é só uma hipótese.'
  const measure = comparacao.medida_principal
  const { before, after } = measurePair(comparacao, measure)
  const gain = comparacao.resumo.ganho_percentual
  const verb = gain >= 0 ? 'melhorou' : 'piorou'
  const moved = `o ${measureName(measure)} ${verb} ${percent(Math.abs(gain))} (de ${ms(before)} para ${ms(after)})`
  if (situacao === 'comprovado') return `Neste cenário, ${moved}.`
  if (situacao === 'promissor')
    return `Neste cenário, ${moved}, mas ainda não o bastante para abrir chamado.`
  if (situacao === 'inconclusivo') return `A medição não permite concluir: ${moved}.`
  return `A mudança foi descartada: ${moved}.`
}

/** How much the machine oscillates and, because of it, which gain counts as proof. */
export function noiseSentence(comparison: Comparacao): string {
  const stability = comparison.estabilidade
  const gain = comparison.resumo.ganho_percentual
  const found = `o medido foi ${gain < 0 ? 'uma piora de ' : ''}${percent(Math.abs(gain))}`
  if (!stability)
    return `O ruído do ambiente (versão original contra ela mesma) não foi medido; ${found}.`
  const required = requiredGain(stability)
  const noise = `A versão original variou ${percent(stability.diferenca_percentual)} contra ela mesma`
  if (required > MIN_GAIN_PERCENT)
    return `${noise}. Por isso, só vale um ganho a partir de ${percent(required)}; ${found}.`
  return `${noise}; ${found}.`
}

const tally: [Status, string, string][] = [
  ['comprovado', 'melhoria comprovada', 'melhorias comprovadas'],
  ['promissor', 'melhoria promissora', 'melhorias promissoras'],
  ['hipotese', 'hipótese sem medição', 'hipóteses sem medição'],
  ['inconclusivo', 'resultado inconclusivo', 'resultados inconclusivos'],
  ['descartado', 'mudança descartada', 'mudanças descartadas'],
]

/** "1 melhoria comprovada, 1 promissora e 1 ponto mantido como está." */
export function conclusion(model: ReportModel): string {
  const parts = tally.flatMap(([status, one, many]) => {
    const total = model.achados.filter((item) => item.situacao === status).length
    return total ? [count(total, one, many)] : []
  })
  if (!model.achados.some((item) => item.situacao === 'comprovado'))
    parts.unshift('Nenhuma melhoria comprovada')
  if (model.sem_recomendacao.length)
    parts.push(
      count(model.sem_recomendacao.length, 'ponto mantido como está', 'pontos mantidos como estão'),
    )
  const last = parts.pop() ?? ''
  return `${parts.length ? `${parts.join(', ')} e ${last}` : last}.`
}
