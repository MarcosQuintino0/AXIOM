import { list } from './blocks.js'
import { count, esc } from './format.js'
import { codePlaces, risksBlock } from './panel-detail.js'
import { block, fold, grid, mark, type Tone } from './panel-parts.js'
import { fewerCalls, moreCalls } from './screen-calls.js'
import { timeSplit } from './screen-charts.js'
import type { ScreenAttempt, ScreenFinding, ScreenReport } from './screen-model.js'
import { measuresTables, pairsTable } from './screen-tables.js'
import { loadTestText, untestedLoad } from './screen-ticket.js'
import { behaviourText, mainResult, screenPath, screenTitle, visitNames } from './screen-words.js'
import { publicationOrder } from './server-change.js'
import { priorityNames, statusNames } from './words.js'

const tones: Record<NonNullable<ScreenAttempt['situacao']>, Tone> = {
  comprovado: 'atencao',
  promissor: 'atencao',
  inconclusivo: 'atencao',
  descartado: 'ruim',
}

function attemptMark({ situacao, substituida }: ScreenAttempt): string {
  if (substituida) return mark('atencao', 'info', 'Substituída, não aplicar')
  return situacao
    ? mark(tones[situacao], 'info', statusNames[situacao])
    : mark('ruim', 'alert', 'Não conferida')
}

const delivered = (report: ScreenReport) => report.achados.filter((item) => item.chamado)

function headline(report: ScreenReport): string {
  const found = delivered(report)
  if (!found.length) return 'Nenhuma mudança de tela foi comprovada'
  const screens = new Set(found.map((item) => item.achado.tela))
  if (screens.size === 1) return `A tela ${[...screens][0]!} melhorou`
  return `${count(screens.size, 'tela melhorou', 'telas melhoraram')}`
}

function findingsTable(report: ScreenReport): string {
  const found = delivered(report)
  if (!found.length) return ''
  const rows = found.map(({ achado, evidence }) => {
    const main = mainResult(evidence.comparison)
    return [
      `<a href="#tela-${esc(achado.id)}">${esc(achado.tela)}</a>`,
      `<span class="tempo suave">${esc(main.before)}</span>`,
      `<span class="tempo ganho">${esc(main.after)}</span>`,
      esc(`${main.gain}, ${visitNames[evidence.comparison.visita_principal]}`),
    ]
  })
  const table = grid({
    label: 'Resultado de cada tela',
    head: ['Tela', 'Antes', 'Depois', 'Resultado'],
    rows,
    numeric: [1, 2, 3],
    size: 'larga',
    stack: true,
  })
  return block('Cada tela', 'Clique em uma tela para ver o detalhe.', table)
}

/** Interrupted runs that were repeated, and the IDs, stay closed for whoever needs them. */
function attemptNotes(tentativas: readonly ScreenAttempt[]): string {
  const repeated = tentativas
    .filter((item) => item.repetida)
    .map((item) => `${item.mudanca} (${item.tela}): ${item.motivos.join('; ')}.`)
  const ids = tentativas.map((item) => `${item.id}: ${item.mudanca} (${item.tela})`)
  const notes = repeated.length
    ? fold('Testes interrompidos que foram repetidos depois', list(repeated))
    : ''
  return `${notes}${fold('Identificação de cada teste', list(ids))}`
}

function attemptsTable({ tentativas }: ScreenReport): string {
  if (!tentativas.length) return ''
  const rows = tentativas
    .filter((item) => !item.repetida)
    .map((item) => [
      `${esc(item.mudanca)}<span class="nota">${esc(item.tela)}</span>`,
      attemptMark(item),
      list(item.motivos),
    ])
  const table = rows.length
    ? grid({
        label: 'Tentativas que não viraram chamado',
        head: ['Mudança testada', 'Situação', 'Por quê'],
        rows,
        size: 'larga',
        stack: true,
      })
    : ''
  return block(
    'Tentativas que não viraram chamado',
    'Ficam aqui para nenhum resultado sumir do relatório.',
    `${table}${attemptNotes(tentativas)}`,
  )
}

/** First view of the screen side; `fallback` makes it the view shown without a tab chosen. */
export function screenOverview(report: ScreenReport, fallback: boolean): string {
  return `<div class="vista${fallback ? ' padrao' : ''}" id="vista-tela"><header><h1>${esc(headline(report))}</h1>
<p class="chamada">Resultado na cópia de teste, no navegador.</p></header>
${findingsTable(report)}
${attemptsTable(report)}</div>`
}

function header({ achado, evidence, chamado }: ScreenFinding): string {
  const link = chamado
    ? `<p class="chamado"><a class="botao principal" href="chamados/${esc(achado.id)}.md">Abrir chamado (.md)</a></p>`
    : ''
  const state = chamado
    ? mark('bom', 'check', 'Ganho comprovado')
    : mark('atencao', 'info', 'Sem chamado')
  return `<a class="voltar" href="#vista-tela">Voltar para as telas</a>
<header class="topo"><div><h1>${esc(screenTitle(achado.acao, evidence.comparison))}</h1>
<p class="meta"><code>${esc(screenPath(evidence.comparison))}</code><span>Prioridade ${priorityNames[achado.prioridade]}</span>${state}</p></div>${link}</header>`
}

function behaviour({ evidence }: ScreenFinding): string {
  const { comportamento } = evidence.comparison
  const pictures = (comportamento?.imagens ?? []).map(
    (item) => `${item.situacao} (${item.janela}): ${item.arquivo}`,
  )
  return block(
    'A tela continua funcionando',
    '',
    `<p>${esc(behaviourText(evidence.comparison))}</p>${pictures.length ? fold('Imagens para olhar', list(pictures)) : ''}`,
  )
}

function tested({ evidence, servidor }: ScreenFinding): string {
  const diff = (label: string, text: string) => fold(label, `<pre>${esc(text)}</pre>`)
  if (!servidor) return diff('Mudança testada', evidence.diff)
  return `${diff('Mudança testada na tela', evidence.diff)}${diff('Mudança testada no servidor', servidor.diff)}`
}

function serverNote({ servidor }: ScreenFinding): string {
  if (!servidor) return ''
  return `<h3>No servidor</h3><p>${esc(servidor.muda)}</p><p>Ordem de publicação: ${esc(publicationOrder(servidor))}</p>`
}

function extra(finding: ScreenFinding): string {
  const { achado, evidence } = finding
  const pending = achado.nao_verificado.length
    ? fold('Para o QA acompanhar: o que este teste não cobriu', list(achado.nao_verificado))
    : ''
  return [
    fold('Por que chegamos a esta situação', list(evidence.comparison.veredito.motivos)),
    fold('Condições do teste', `<p>${esc(achado.condicoes)}</p>`),
    tested(finding),
    pending,
  ].join('')
}

/** More calls are for the developer to judge; fewer are part of the result. */
function callsNote(finding: ScreenFinding): string {
  const { calls } = finding.evidence
  const more = [...moreCalls(calls), ...untestedLoad(finding), ...loadTestText(finding)]
  if (moreCalls(calls).length)
    return block('Chamadas ao servidor: o dev precisa avaliar', '', list(more))
  const fewer = fewerCalls(calls)
  return fewer ? block('Chamadas ao servidor', '', `<p>${esc(fewer)}</p>`) : ''
}

/** Everything about one screen finding. */
export function screenDetail(finding: ScreenFinding): string {
  const { achado, evidence } = finding
  return `<article class="vista detalhe-tela" id="tela-${esc(achado.id)}">
${header(finding)}
<section><h2>O que acontece hoje</h2><p>${esc(achado.explicacao)}</p><p>${esc(achado.causa.texto)}</p>
<h3>O que mudar</h3><p>${esc(achado.solucao.muda)}</p>${serverNote(finding)}</section>
${block('Antes e depois', '', measuresTables(evidence.comparison))}
${block('Onde foi o tempo', 'Partes do tempo até os dados aparecerem, em uma visita típica. Por ser uma visita só, o total pode diferir um pouco da tabela.', timeSplit(evidence))}
${block('Cada repetição', 'A medida que decide, em cada par de antes e depois.', pairsTable(evidence.comparison))}
${behaviour(finding)}
${callsNote(finding)}
${risksBlock(finding)}
${codePlaces(finding)}
${block('Por que dá para confiar no resultado', '', extra(finding))}
</article>`
}

/** Pictures the screen findings cite, for the pictures view; empty without any. */
export function screenPictures({ achados }: ScreenReport): string {
  return achados
    .flatMap(({ achado, imagens }) => {
      if (!imagens) return []
      const figure = (label: string, data: string) =>
        `<figure><figcaption><strong>${label}</strong></figcaption><img src="${esc(data)}" alt="${esc(`Tela ${achado.tela}, ${label.toLowerCase()}`)}"></figure>`
      return [
        `<section><h2><a href="#tela-${esc(achado.id)}">${esc(achado.tela)}</a></h2>${figure('Antes', imagens.antes)}${figure('Depois', imagens.depois)}</section>`,
      ]
    })
    .join('\n')
}
