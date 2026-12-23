import type { Comparacao } from '../../../contracts/performance.js'
import { esc, ms, notMeasured } from './format.js'
import type { KeptApi } from './kept.js'
import type { ReportFinding, ReportModel } from './model.js'
import { measurePair } from './numbers.js'
import { apiTotal, block, grid, inWords, nameOf, ranked } from './panel-parts.js'
import { faster, speedText, statusNames } from './words.js'

/** Only a proven change that also lowered the time shown here counts as faster. */
function improved({ comparacao, situacao }: ReportFinding): boolean {
  if (!comparacao || situacao !== 'comprovado') return false
  const { before, after } = measurePair(comparacao, 'p95')
  return faster(before, after)
}

function headline(model: ReportModel): string {
  const total = apiTotal(model)
  if (!total) return 'Nenhuma API foi analisada'
  const done = new Set(model.achados.filter(improved).map((item) => item.achado.api)).size
  if (total === 1)
    return done
      ? 'A API analisada ficou mais rápida'
      : 'A API analisada não teve melhora comprovada'
  if (!done) return `Nenhuma das ${inWords(total)} APIs teve melhora comprovada`
  if (done === total) return `As ${inWords(total)} APIs ficaram mais rápidas`
  const start = inWords(done).replace(/^./, (letter) => letter.toUpperCase())
  return `${start} das ${inWords(total)} APIs ${done === 1 ? 'ficou mais rápida' : 'ficaram mais rápidas'}`
}

const figure = (label: string, value: string, tone = '') =>
  `<div><span class="suave">${label}</span><strong class="${tone}">${esc(value)}</strong></div>`

function wholeResult(comparison: Comparacao): string {
  const { before, after } = measurePair(comparison, 'p95')
  const status = comparison.veredito.situacao
  const proven = status === 'comprovado'
  const slower = after > before ? `, ${speedText(before, after, 'o')}` : ''
  const verdict = proven
    ? speedText(before, after, 'o')
    : `Sem ganho comprovado (${statusNames[status].toLowerCase()})${slower}`
  const tone = proven && faster(before, after) ? 'ganho' : ''
  return `<div class="numeros">${figure('Antes', ms(before), 'suave')}${figure('Depois', ms(after), tone)}${figure('Resultado', verdict)}</div>`
}

function wholeSystem({ conjunto }: ReportModel): string {
  if (!conjunto)
    return block(
      'Sistema inteiro',
      'As mudanças juntas, no sistema inteiro, não foram medidas.',
      '',
    )
  const lead = 'Várias APIs usadas ao mesmo tempo, com as mudanças juntas.'
  return block('Sistema inteiro', lead, wholeResult(conjunto))
}

const quiet = (text: string) => `<span class="suave pequeno">${esc(text)}</span>`

const time = (value: string, tone: string) => `<span class="tempo ${tone}">${esc(value)}</span>`

function verdictText(finding: ReportFinding, before: number, after: number): string {
  if (finding.situacao === 'comprovado') return time(speedText(before, after, 'a'), '')
  const texts = {
    promissor: 'Promissor, ainda não comprovado',
    inconclusivo: 'Inconclusivo, não permite concluir',
    descartado: 'Mudança descartada',
    hipotese: 'Hipótese, sem medição',
  }
  const slower = after > before ? ` (${speedText(before, after, 'a')})` : ''
  return quiet(`${texts[finding.situacao]}${slower}`)
}

function findingRow(finding: ReportFinding): string[] {
  const { achado, comparacao } = finding
  const name = `<a href="#${esc(achado.id)}">${esc(nameOf(achado))}</a>`
  if (!comparacao) return [name, quiet(notMeasured), quiet(notMeasured), verdictText(finding, 0, 0)]
  const { before, after } = measurePair(comparacao, 'p95')
  return [
    name,
    time(ms(before), 'suave'),
    time(ms(after), improved(finding) ? 'ganho' : ''),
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
      ? 'As mantidas têm o tempo medido no código atual.'
      : '',
  ]
  const table = grid({
    label: 'Resultado de cada API',
    head: ['API', 'Antes', 'Depois', 'Resultado'],
    rows,
    numeric: [1, 2, 3],
    size: 'larga',
  })
  return block('Cada API', hints.filter(Boolean).join(' '), table)
}

/** First view: how many APIs got faster, the whole system and each API. */
export function overviewView(model: ReportModel): string {
  return `<div class="vista" id="vista-geral"><header><h1>${esc(headline(model))}</h1>
<p class="chamada">Resultado na cópia de teste. Cada tempo mostra em até quanto 95 de cada 100 chamadas terminam.</p></header>
${wholeSystem(model)}
${eachApi(model)}</div>`
}
