import type { Comparacao } from '../../../contracts/performance.js'
import { esc, ms, notMeasured } from './format.js'
import type { KeptApi } from './kept.js'
import type { ReportFinding, ReportModel, Status } from './model.js'
import { across, measureName, toldMeasure, toldPair } from './numbers.js'
import { anchor, apiTotal, block, grid, inWords, nameOf, ranked } from './panel-parts.js'
import { fasterAtP95, provenText, speedText, wholeVerdict } from './words.js'

/** True when the gain also shows at p95, the time of this view. */
const atP95 = ({ comparacao }: ReportFinding) => comparacao !== null && fasterAtP95(comparacao)

/** "ficaram mais rápidas" only when every proven gain shows in the times of this view. */
function headline(model: ReportModel): string {
  const total = apiTotal(model)
  if (!total) return 'Nenhuma API foi analisada'
  const proven = model.achados.filter((item) => item.situacao === 'comprovado')
  const done = new Set(proven.map((item) => item.achado.api)).size
  const shown = proven.every(atP95)
  const one = shown ? 'ficou mais rápida' : 'tem melhoria comprovada'
  const many = shown ? 'ficaram mais rápidas' : 'têm melhoria comprovada'
  if (total === 1) return `A API analisada ${done ? one : 'não teve melhora comprovada'}`
  if (!done) return `Nenhuma das ${inWords(total)} APIs teve melhora comprovada`
  if (done === total) return `As ${inWords(total)} APIs ${many}`
  const start = inWords(done).replace(/^./, (letter) => letter.toUpperCase())
  return `${start} das ${inWords(total)} APIs ${done === 1 ? one : many}`
}

const figure = (label: string, value: string, tone = '') =>
  `<div><span class="suave">${label}</span><strong class="${tone}">${esc(value)}</strong></div>`

function wholeResult(comparison: Comparacao): string {
  const { before, after } = toldPair(comparison)
  const name = measureName(toldMeasure(comparison))
  const proven = comparison.veredito.situacao === 'comprovado'
  const shown = fasterAtP95(comparison)
  const gain = proven && shown ? 'ganho' : ''
  const tone = proven && !shown ? 'frase' : gain
  return `<div class="numeros">${figure(`Antes (${name})`, ms(before), 'suave')}${figure(`Depois (${name})`, ms(after), gain)}${figure('Resultado', wholeVerdict(comparison), tone)}</div>`
}

const provenChanges = ({ achados }: ReportModel) =>
  new Set(
    achados.filter((item) => item.situacao === 'comprovado').map((item) => item.achado.comparacao),
  ).size

function wholeSystem(model: ReportModel): string {
  const { conjunto } = model
  if (!conjunto)
    return provenChanges(model) > 1
      ? block('Sistema inteiro', 'As mudanças juntas, no sistema inteiro, não foram medidas.', '')
      : ''
  const { before, after } = across(conjunto, 'mediana_ms')
  const measured = model.achados.find(({ achado }) => achado.api === conjunto.api)?.achado
  const lead = `As mudanças juntas, na mesma comparação. A chamada típica foi de ${ms(before)} para ${ms(after)}. Medido no teste de ${measured?.nome ?? conjunto.api}.`
  return block('Sistema inteiro', lead, wholeResult(conjunto))
}

const quiet = (text: string) => `<span class="suave pequeno">${esc(text)}</span>`

const time = (value: string, tone: string) => `<span class="tempo ${tone}">${esc(value)}</span>`

function verdictText(finding: ReportFinding, before: number, after: number): string {
  const { comparacao, situacao } = finding
  if (situacao === 'comprovado' && comparacao) {
    const text = provenText(comparacao, 'a')
    return atP95(finding) ? time(text, '') : `<span>${esc(text)}</span>`
  }
  const texts: Record<Status, string> = {
    comprovado: 'Ganho comprovado',
    promissor: 'Promissor, ainda não comprovado',
    inconclusivo: 'Inconclusivo, não permite concluir',
    descartado: 'Mudança descartada',
    hipotese: 'Hipótese, sem medição',
  }
  const slower = after > before ? ` (${speedText(before, after, 'a')})` : ''
  return quiet(`${texts[situacao]}${slower}`)
}

function findingRow(finding: ReportFinding): string[] {
  const { achado, comparacao } = finding
  const name = `<a href="#${esc(anchor(achado.id))}">${esc(nameOf(achado))}</a>`
  if (!comparacao) return [name, quiet(notMeasured), quiet(notMeasured), verdictText(finding, 0, 0)]
  const { before, after } = toldPair(comparacao)
  return [
    name,
    time(ms(before), 'suave'),
    time(ms(after), finding.situacao === 'comprovado' && atP95(finding) ? 'ganho' : ''),
    verdictText(finding, before, after),
  ]
}

function keptRow(item: KeptApi): string[] {
  const current = item.p95AtualMs === null ? quiet(notMeasured) : time(ms(item.p95AtualMs), 'suave')
  return [
    `<span>${esc(nameOf(item))}</span>`,
    current,
    quiet('sem mudança'),
    quiet('Mantida como está'),
  ]
}

function eachApi(model: ReportModel): string {
  const kept = [...model.sem_recomendacao].sort(
    (left, right) => (right.p95AtualMs ?? -1) - (left.p95AtualMs ?? -1),
  )
  const rows = [...ranked(model).map(findingRow), ...kept.map(keptRow)]
  if (!rows.length) return ''
  const hints = [
    model.achados.length ? 'Clique em uma API com link para ver o detalhe.' : '',
    kept.some((item) => item.p95AtualMs !== null)
      ? 'Nas mantidas, o número é o tempo da rodada citada na análise, no código atual.'
      : '',
  ]
  const table = grid({
    label: 'Resultado de cada API',
    head: ['API', 'Antes', 'Depois', 'Resultado'],
    rows,
    numeric: [1, 2, 3],
    size: 'larga',
    stack: true,
  })
  return block('Cada API', hints.filter(Boolean).join(' '), table)
}

/** What the times of this view mean, which depends on how each API was measured. */
function timesLegend(model: ReportModel): string {
  const measured = [...model.achados.map((item) => item.comparacao), model.conjunto].filter(
    (item) => !!item,
  )
  const quick = measured.filter((item) => toldMeasure(item) === 'mediana').length
  const share = 'Cada tempo mostra em até quanto 95 de cada 100 chamadas terminam.'
  if (!quick) return share
  const typical = 'mostra o tempo típico: metade das chamadas termina em até ele.'
  return quick === measured.length
    ? `Cada tempo ${typical}`
    : `${share} Nas provas rápidas, o número ${typical}`
}

/** First view: how many APIs got faster, the whole system and each API. */
export function overviewView(model: ReportModel): string {
  return `<div class="vista" id="vista-geral"><header><h1>${esc(headline(model))}</h1>
<p class="chamada">Resultado na cópia de teste. ${timesLegend(model)}</p></header>
${wholeSystem(model)}
${eachApi(model)}</div>`
}
