import type {
  ComparacaoDeTela,
  ComportamentoDeTela,
  LinhaDeMedida,
  MedidaQueDecide,
} from '../../../contracts/screen-compare.js'
import type { TipoDeVisita } from '../../../contracts/screen-measure.js'
import { DECIDING, type MeasureKey } from '../screen/compare/measures.js'
import { MIN_GAIN_PERCENT } from '../screen/compare/verdict.js'
import { notMeasured, num } from './format.js'

const oneDecimal = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
})

const share = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 })
const percent = (value: number) => `${share.format(value)}%`

/** "4,6 s" from one second on, "401 ms" below it. */
export function duration(value: number | null): string {
  if (value === null) return notMeasured
  return value >= 1000 ? `${oneDecimal.format(value / 1000)} s` : `${num(Math.round(value))} ms`
}

const size = (value: number | null) =>
  value === null ? notMeasured : `${num(Math.round(value / 1024))} KB`

interface Name {
  nome: string
  show: (value: number | null) => string
}

/** Measures in the order they are told. */
const names: [MeasureKey, Name][] = [
  ['dados_prontos_ms', { nome: 'Dados prontos', show: duration }],
  ['conteudo_principal_ms', { nome: 'Conteúdo principal apareceu', show: duration }],
  ['primeira_pintura_ms', { nome: 'Primeira coisa apareceu', show: duration }],
  ['tela_travada_ms', { nome: 'Tela travada', show: duration }],
  ['tela_pulando', { nome: 'Tela pulando (quanto menor, melhor)', show: num }],
  ['bytes_total', { nome: 'Tamanho baixado', show: size }],
  ['bytes_script', { nome: 'Tamanho do código baixado', show: size }],
  ['requisicoes', { nome: 'Pedidos ao servidor e de arquivos', show: num }],
]

export const visitNames: Record<TipoDeVisita, string> = {
  primeira: 'primeira visita',
  retorno: 'ao voltar',
}

export interface MeasureRow {
  key: MeasureKey
  /** The change is larger than the noise and than 10%. */
  real: boolean
  nome: string
  visita: TipoDeVisita
  before: string
  after: string
  difference: string
  tone: 'melhor' | 'pior' | 'igual'
  /** The number went up, which is worse for every measure here. */
  larger: boolean
}

interface Told {
  difference: string
  tone: MeasureRow['tone']
  real?: boolean
}

/** Told for a drop of at least 10% that stays within the noise: its size, never as a gain. */
const UNCONFIRMED = 'não confirmado: a medição oscilou muito'

/** A large change of a secondary measure that the comparison did not confirm. */
const BY_CHANCE = 'não confirmado: pode ter sido sorte'

/**
 * A measure other than the deciding one is only told as larger or smaller when the comparison
 * confirmed it. `real` still says that it left the noise, to explain a verdict.
 */
function unconfirmed(found: Told, large: boolean): Told {
  const doubt = found.real ? BY_CHANCE : UNCONFIRMED
  const difference = large ? doubt : 'sem mudança relevante'
  return { difference, tone: 'igual', real: found.real === true }
}

/** Written by the comparison on each measure; absent in older files, which confirm nothing. */
type Line = LinhaDeMedida & { confirmada?: boolean }

/** Only a change of at least 10% that is larger than the noise is presented as an improvement. */
function told(before: number, after: number, noise: number): Told {
  if (before === after) return { difference: 'igual', tone: 'igual' }
  const worse = after > before
  const share = before > 0 ? (Math.abs(after - before) / before) * 100 : null
  const real = Math.abs(after - before) > noise && (share === null || share >= MIN_GAIN_PERCENT)
  const size = share === null ? 'apareceu' : `${percent(share)} ${worse ? 'maior' : 'menor'}`
  const difference = real ? size : `${size}, dentro da variação normal`
  if (worse) return { difference, tone: 'pior', real }
  if (real) return { difference: size, tone: 'melhor', real }
  const large = share !== null && share >= MIN_GAIN_PERCENT
  return { difference: large ? `${size}, ${UNCONFIRMED}` : 'sem mudança relevante', tone: 'igual' }
}

function measureRow(
  [key, { nome, show }]: [MeasureKey, Name],
  visita: TipoDeVisita,
  comparison: ComparacaoDeTela,
): MeasureRow | null {
  const line: Line | undefined = comparison.medidas[visita][key]
  if (!line || line.original === null || line.alterada === null) return null
  const before = show(line.original)
  const after = show(line.alterada)
  const found = told(line.original, line.alterada, line.oscilacao ?? 0)
  const deciding =
    key === DECIDING[comparison.medida_principal].key && visita === comparison.visita_principal
  const large =
    line.original === 0 ||
    Math.abs(line.alterada - line.original) / line.original >= MIN_GAIN_PERCENT / 100
  const judged = deciding || line.confirmada === true ? found : unconfirmed(found, large)
  const shown = before === after ? { difference: 'igual', tone: 'igual' as const } : judged
  const larger = line.alterada > line.original
  return { key, nome, visita, before, after, larger, real: false, ...shown }
}

const FIRST_PAINT = 'Primeira coisa apareceu'

const echoes = (other: MeasureRow, row: MeasureRow) =>
  other.nome === 'Conteúdo principal apareceu' &&
  other.visita === row.visita &&
  other.before === row.before &&
  other.after === row.after

/**
 * Every measure of both visits that the evidence has. The first paint is left out when it only
 * repeats the main content.
 */
export function measureRows(comparison: ComparacaoDeTela): MeasureRow[] {
  const rows = names.flatMap((name) =>
    (['primeira', 'retorno'] as const).flatMap((visit) => {
      const row = measureRow(name, visit, comparison)
      return row ? [row] : []
    }),
  )
  const repeated = rows
    .filter((row) => row.nome === FIRST_PAINT)
    .every((row) => rows.some((other) => echoes(other, row)))
  return repeated ? rows.filter((row) => row.nome !== FIRST_PAINT) : rows
}

/** Only what matters: the measure that decides, real improvements and anything that got worse. */
export function relevantRows(comparison: ComparacaoDeTela): MeasureRow[] {
  const deciding = DECIDING[comparison.medida_principal].key
  return measureRows(comparison).filter((row) => row.tone !== 'igual' || row.key === deciding)
}

interface Phrase {
  /** Ends the title, after what the user does. */
  title: (before: string) => string
  /** Starts the sentence that tells how much it improved. */
  subject: string
  show: (value: number | null) => string
}

const phrases: Record<MedidaQueDecide, Phrase> = {
  'dados-prontos': {
    title: (before) => `leva ${before}`,
    subject: 'O tempo até os dados aparecerem ficou',
    show: duration,
  },
  'conteudo-principal': {
    title: (before) => `demora ${before} para mostrar o conteúdo principal`,
    subject: 'O tempo até o conteúdo principal aparecer ficou',
    show: duration,
  },
  'tela-travada': {
    title: (before) => `deixa a tela travada por ${before}`,
    subject: 'O tempo com a tela travada ficou',
    show: duration,
  },
  'tela-pulando': {
    title: () => 'faz a tela pular',
    subject: 'O quanto a tela pula ficou',
    show: num,
  },
}

/** Path of the screen without its query, which only carries test data. */
export const screenPath = (comparison: ComparacaoDeTela) => comparison.caminho.split('?')[0]!

/** The deciding measure in words, with the values of the summary of the comparison. */
export function mainResult({ medida_principal: measure, resumo }: ComparacaoDeTela) {
  const phrase = phrases[measure]
  return {
    before: phrase.show(resumo.original),
    after: phrase.show(resumo.alterada),
    gain: `${percent(Math.abs(resumo.ganho_percentual))} ${resumo.ganho_percentual < 0 ? 'maior' : 'menor'}`,
    subject: phrase.subject,
    title: phrase.title(phrase.show(resumo.original)),
  }
}

/** The user problem as a title, with the time written by the report. */
export function screenTitle(acao: string, comparison: ComparacaoDeTela): string {
  const back = comparison.visita_principal === 'retorno' ? ' ao voltar' : ''
  return `${acao.trim()} ${mainResult(comparison).title}${back}`
}

const situation = (name: string) =>
  name === 'abertura' ? 'abrir a tela' : name.replace(/^(?:conferir|estado): /, '')

/** "abrir a tela, trocar cliente e extrato com erro". */
export function situations(names: readonly string[]): string {
  const all = names.map(situation)
  const last = all.pop() ?? ''
  return all.length ? `${all.join(', ')} e ${last}` : last
}

/** "As previsto" only for declared calls; more of them at once is told as it is. */
function callsText({ declaradas, chamadas_mudaram }: ComportamentoDeTela): string {
  if (declaradas.length)
    return 'As chamadas ao servidor mudaram como previsto, e textos, botões e erros ficaram iguais.'
  return chamadas_mudaram
    ? 'A tela passa a fazer mais chamadas ao servidor ao mesmo tempo. Textos, botões e erros ficaram iguais.'
    : 'Textos, botões, erros e chamadas ao servidor ficaram iguais.'
}

/** What the behaviour check found, in one or two sentences. */
export function behaviourText({ comportamento }: Pick<ComparacaoDeTela, 'comportamento'>): string {
  if (!comportamento) return 'O comportamento não foi comparado.'
  const { situacoes, reprovam, imagens } = comportamento
  const compared = `Comparamos ${situations(situacoes)}, em janela larga e estreita`
  if (!comportamento.leitura_confiavel)
    return `${compared}, mas a leitura da tela não foi confiável e nada se conclui dela.`
  if (reprovam.length)
    return `${compared}: ${num(reprovam.length)} diferença(s) no que a tela mostra ou faz.`
  const calls = callsText(comportamento)
  const pictures = imagens.length
    ? ` A aparência mudou em ${num(imagens.length)} ponto(s), que estão no painel para olhar.`
    : ''
  const noData = comportamento.sem_chamadas_de_dados
    ? ' A tela não faz chamadas de dados depois de aberta, então não há respostas do servidor para simular.'
    : ''
  return `${compared}. ${calls}${noData}${pictures}`
}
