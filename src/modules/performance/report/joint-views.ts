import type { Braco } from '../../../contracts/screen-joint.js'
import { ARM_NAMES } from '../joint/describe.js'
import { DECIDING, MEASURES } from '../screen/compare/measures.js'
import { list } from './blocks.js'
import { esc, num } from './format.js'
import {
  armsOf,
  armValue,
  isDependent,
  roundOfBlock,
  splitOfArm,
  type WholeComparison,
} from './joint-arms.js'
import type { WholeScreen } from './joint-model.js'
import { togetherText, valueText } from './joint-words.js'
import type { ReportModel } from './model.js'
import { block, fold, grid, mark } from './panel-parts.js'
import { timeBar, timeParts } from './screen-charts.js'
import { relationsOf } from './screen-related.js'
import { behaviourText, duration, visitNames } from './screen-words.js'
import { statusNames } from './words.js'

const share = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 })

function gainText(comparison: WholeComparison, arm: Braco): string {
  if (arm === 'A') return 'situação atual'
  const { so_api: api, juntas } = comparison.resumo
  // `so_tela` only exists when the screen was measured alone.
  const screen = 'so_tela' in comparison.resumo ? comparison.resumo.so_tela : juntas
  const { ganho_percentual: gain } = arm === 'B' ? api : arm === 'C' ? screen : juntas
  if (gain === 0) return 'igual a hoje'
  return `${share.format(Math.abs(gain))}% ${gain > 0 ? 'melhor' : 'pior'} que hoje`
}

/** One row per situation: today, only the API, only the screen, both. */
function chart(comparison: WholeComparison): string {
  const arms = armsOf(comparison)
  const largest = Math.max(...arms.map((arm) => armValue(comparison, arm)))
  const rows = arms.map((arm) => {
    const value = armValue(comparison, arm)
    const width = (largest > 0 ? (value / largest) * 100 : 0).toFixed(2)
    return `<div class="barra-braco"><span>${ARM_NAMES[arm]}</span><span class="trilho"><i class="parte braco-${arm}" style="width:${width}%" aria-hidden="true"></i></span><strong>${esc(valueText(comparison, value))}</strong><small>${gainText(comparison, arm)}</small></div>`
  })
  return rows.join('')
}

function split(comparison: WholeComparison): string {
  const visit = comparison.visita_principal
  const arms = armsOf(comparison)
  const found = arms.flatMap((arm) => {
    const value = splitOfArm(comparison, arm)[visit]
    return value ? [{ arm, value }] : []
  })
  if (found.length !== arms.length) return ''
  const largest = Math.max(...found.map(({ value }) => value.total_ms))
  const table = grid({
    label: `Onde foi o tempo, ${visitNames[visit]}`,
    head: ['Parte', ...found.map(({ arm }) => ARM_NAMES[arm])],
    rows: timeParts.map(([key, name, tone]) => [
      `<i class="chave ${tone}" aria-hidden="true"></i>${name}`,
      ...found.map(({ value }) => duration(value[key])),
    ]),
    numeric: found.map((_, index) => index + 1),
    size: 'media',
  })
  const bars = found.map(({ arm, value }) => timeBar(ARM_NAMES[arm], value, largest)).join('')
  return block(
    'Onde foi o tempo em cada situação',
    'Uma visita típica de cada situação; por isso o total pode diferir um pouco do quadro acima.',
    `${bars}${table}`,
  )
}

function ticketLink(
  { achado, chamado }: { achado: { id: string }; chamado: boolean },
  tab: 'API' | 'Tela',
): string {
  const id = esc(achado.id)
  return chamado
    ? `<a href="chamados/${id}.md">Chamado ${id}</a>`
    : `${id}: ainda sem chamado; o motivo está na aba ${tab}`
}

const orders = {
  antes: (other: string) => `publique ${other} antes`,
  depois: (other: string) => `publique ${other} depois`,
  qualquer: () => 'os dois podem ser publicados em qualquer ordem',
}

/** The order declared between the two findings, seen from the screen ticket. */
function publication(model: ReportModel, { tela, api }: WholeScreen): string {
  if (!api) return ''
  const found = relationsOf(model, tela.achado.id).find((item) => item.achado === api.achado.id)
  if (!found) return 'A ordem de publicação entre os dois não foi informada.'
  const sentence = orders[found.ordem](`o da API (${api.achado.id})`)
  return `Ordem de publicação: ${sentence}.`
}

function tickets(model: ReportModel, whole: WholeScreen): string {
  const items = [
    ...(whole.api ? [`API: ${ticketLink(whole.api, 'API')}`] : []),
    `Tela: ${ticketLink(whole.tela, 'Tela')}`,
  ]
  const order = publication(model, whole)
  return block(
    'Chamados de cada lado',
    '',
    `<ul>${items.map((item) => `<li>${item}</li>`).join('')}</ul>${order && `<p>${esc(order)}</p>`}`,
  )
}

function newLoad({ comparison, tela }: WholeScreen): string {
  if (!comparison.api_precisa_de_nova_carga) return ''
  const done = tela.testes.map(
    (test) =>
      `Testada: ${test.api}, com ${num(test.chamadas_por_segundo)} chamadas por segundo (${test.id}).`,
  )
  const missing = tela.semTeste.map((route) => `Falta testar: ${route}.`)
  return block(
    'A API precisa de um novo teste de carga',
    `Porque ${comparison.motivo_da_nova_carga ?? 'a tela passa a chamar mais a API'}.`,
    list([...done, ...missing]),
  )
}

function repetitions(comparison: WholeComparison): string {
  const { key } = DECIDING[comparison.medida_principal]
  const visit = comparison.visita_principal
  const arms = armsOf(comparison)
  return grid({
    label: `Cada repetição, ${MEASURES[key]!.label}`,
    head: ['Repetição', ...arms.map((arm) => ARM_NAMES[arm])],
    rows: comparison.blocos.map((item, index) => [
      String(index + 1),
      ...arms.map((arm) => {
        const value = MEASURES[key]!.value(roundOfBlock(item, arm).medidas[visit])
        return value === null ? '-' : esc(valueText(comparison, value))
      }),
    ]),
    numeric: arms.map((_, index) => index + 1),
    size: 'media',
  })
}

const measuredSituations = (wholes: readonly WholeScreen[]) =>
  wholes.every(({ comparison }) => isDependent(comparison))
    ? 'como está hoje, só com a API nova e com as duas, porque a tela nova precisa da API nova'
    : 'como está hoje, só com a API nova, só com a tela nova e com as duas'

function measurement(model: ReportModel, whole: WholeScreen): string {
  const { comparison, notas } = whole
  const { situacao, motivos } = comparison.veredito
  const tone = situacao === 'comprovado' ? 'bom' : situacao === 'descartado' ? 'ruim' : 'atencao'
  const measured = comparison.blocos.length > 0
  const numbers = measured
    ? `${chart(comparison)}${notas.length ? list(notas) : ''}${split(comparison)}`
    : ''
  const why =
    situacao === 'comprovado'
      ? ''
      : list(motivos.filter((item) => !notas.includes(item)).slice(0, 2))
  return `<section><h2>${esc(comparison.nome)} (${esc(whole.tela.achado.id)})</h2><p>${mark(tone, tone === 'bom' ? 'check' : 'info', statusNames[situacao])}</p>
${why}
${numbers}
${newLoad(whole)}
${tickets(model, whole)}
${block(
  'Por que dá para confiar no resultado',
  '',
  [
    fold('Por que chegamos a esta situação', list(motivos)),
    fold('A tela continua funcionando', `<p>${esc(behaviourText(comparison))}</p>`),
    measured ? fold('Cada repetição', repetitions(comparison)) : '',
  ].join(''),
)}</section>`
}

function headline(wholes: readonly WholeScreen[]): string {
  const [first] = wholes
  if (wholes.length !== 1 || !first) return 'Tela e API medidas juntas'
  const { comparison, tela } = first
  if (comparison.veredito.situacao !== 'comprovado')
    return `${tela.achado.tela}: as duas mudanças juntas ainda não foram comprovadas`
  return `${tela.achado.tela}: com as duas mudanças, ${togetherText(comparison)}`
}

/** The tab of the whole screen: what each side contributed and what both give together. */
export function wholeView(model: ReportModel, wholes: readonly WholeScreen[]): string {
  return `<div class="vista" id="vista-inteira"><header><h1>${esc(headline(wholes))}</h1>
<p class="chamada">Medimos na cópia de teste: ${measuredSituations(wholes)}.</p></header>
${wholes.map((whole) => measurement(model, whole)).join('\n')}</div>`
}

/** Stylesheet additions of the tab, which also becomes the view shown first. */
export const wholeStyle = `
main:not(:has(:target))>#vista-geral,main:not(:has(:target))>.vista.padrao{display:none}
main:not(:has(:target))>#vista-inteira{display:block}
body:not(:has(.vista:target)) .abas a[href="#vista-geral"]{background:none;color:var(--suave);font-weight:400}
body:not(:has(.vista:target)) .abas a[href="#vista-inteira"],
body:has(#vista-inteira:target) .abas a[href="#vista-inteira"]{background:var(--ativa);color:var(--texto);font-weight:600}
.barra-braco{display:grid;grid-template-columns:5rem minmax(0,1fr) 5rem 11rem;gap:12px;align-items:center;margin-bottom:8px;font-variant-numeric:tabular-nums}
.barra-braco strong{text-align:right;white-space:nowrap}
.barra-braco small{color:var(--suave)}
.braco-A{background:#8a9699}
.braco-B{background:#56b4e9}
.braco-C{background:#cc79a7}
.braco-D{background:#4fbf8b}
@media screen and (max-width:640px){.barra-braco{grid-template-columns:4.5rem minmax(0,1fr) 4.5rem}.barra-braco small{grid-column:2/4}}
@media print{.barra-braco .parte{print-color-adjust:exact;-webkit-print-color-adjust:exact}}
`
