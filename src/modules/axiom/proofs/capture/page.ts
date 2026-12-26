/* The sales screen of the fictional Mercado Demo. Every value comes from the laboratory. */
import { esc, join } from '../../design/html.js'
import { money } from '../../missions/money.js'
import { clientScript, styles } from './assets.js'
import type { SaleRecords } from './model.js'

interface Frame {
  version: string
  /** One-time code of the open step, or an empty string when nothing may be sent. */
  ticket: string
  /** Value that lets the own style and script run. */
  nonce: string
}
export interface ListQuery {
  search: string
  from: string
  to: string
}

const clock = new Intl.DateTimeFormat('pt-BR', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  fractionalSecondDigits: 3,
})
const timeOf = (iso: string) => (Number.isNaN(Date.parse(iso)) ? iso : clock.format(new Date(iso)))
const dayOf = (date: string) => date.split('-').reverse().join('/')
const states = { paid: 'Paga', cancelled: 'Cancelada' }

function frame(title: string, { version, ticket, nonce }: Frame, bodyHtml: string): string {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width"><meta name="envio" content="${esc(ticket)}">
<link rel="icon" href="data:,"><title>${esc(title)} · Mercado Demo</title>
<style nonce="${nonce}">${styles}</style></head><body>
<header><strong>Mercado Demo</strong><nav><a href="/vendas">Vendas</a><a href="/vendas/nova">Nova venda</a></nav>
<span>Loja de teste · versão ${esc(version)}</span></header>
<main>${bodyHtml}</main><script nonce="${nonce}">${clientScript}</script></body></html>`
}

const answers = (label: string, address: string) =>
  `<section id="respostas" hidden aria-live="polite"><h2>Resposta do sistema</h2><ol></ol>
<a id="continuar" class="button" href="${esc(address)}">${esc(label)}</a></section>`

const badge = (state: SaleRecords['state']) =>
  `<span class="badge ${state}" id="situacao">${states[state]}</span>`

/** Form of a new sale. */
export function newSalePage(settings: Frame): string {
  return frame(
    'Nova venda',
    settings,
    `<h1>Nova venda</h1><div class="narrow"><form class="card stack" data-acao="/api/vendas">
<label>Valor da venda (R$)<input name="centavos" inputmode="decimal" autocomplete="off" required
 pattern="[0-9]+,[0-9]{2}" placeholder="0,00"></label>
<label>Parcelas<input name="parcelas" type="number" min="1" max="24" required></label>
<label>Data da venda<input name="data" autocomplete="off" required
 pattern="[0-9]{2}/[0-9]{2}/[0-9]{4}" placeholder="dd/mm/aaaa"></label>
<button>Registrar venda</button></form>${answers('Abrir a venda', '/vendas')}</div>`,
  )
}

function facts(records: SaleRecords): string {
  const installments = records.installments.map((cents, at) => `${at + 1}ª ${money(cents)}`)
  const rows = [
    ['Valor pago', money(records.cents), 'valor'],
    ['Saldo da venda', money(records.balance), 'saldo'],
    ['Data', dayOf(records.date), 'data'],
    ['Pagamento', records.payment, 'pagamento'],
    ['Parcelas', installments.join(', '), 'parcelas'],
    ['Observação', records.note || 'Sem observação', 'observacao-salva'],
  ]
  const cells = rows.map(
    ([label = '', value = '', id = '']) =>
      `<div><dt>${esc(label)}</dt><dd id="${id}">${esc(value)}</dd></div>`,
  )
  return `<dl class="card facts">${cells.join('')}</dl>`
}

function actions(sale: string): string {
  const path = `/api/vendas/${esc(sale)}`
  return `<div class="card stack"><h2>Ações</h2>
<form class="line" data-acao="${path}/cancelamento"><label>Pedidos ao mesmo tempo
<input name="pedidos" type="number" min="1" max="6" value="1"></label>
<button class="danger">Cancelar venda</button></form>
<form class="line" data-acao="${path}/observacao"><label>Nova observação
<input name="observacao" maxlength="1000" autocomplete="off"></label><button>Salvar observação</button></form>
<form data-acao="${path}/comprovante"><button>Enviar comprovante</button></form></div>`
}

interface Entry {
  id?: string
  time: string
  text: string
}
function block(id: string, title: string, entries: Entry[], empty: string): string {
  const rows = entries.map(
    (entry) =>
      `<li>${join(entry.id && `<b>${esc(entry.id)}</b>`)}<span>${esc(entry.text)}</span><time>${esc(timeOf(entry.time))}</time></li>`,
  )
  const content = rows.length > 0 ? `<ul>${rows.join('')}</ul>` : `<p>${esc(empty)}</p>`
  return `<section class="card" id="${id}"><h2>${esc(title)} <b class="count">${entries.length}</b></h2>${content}</section>`
}
const valued = (items: SaleRecords['refunds']): Entry[] =>
  items.map(({ id, time, cents }) => ({ id, time, text: money(cents) }))

/** A sale with its actions and everything that the product recorded about it. */
export function salePage(settings: Frame, records: SaleRecords): string {
  const receipts = records.receipts.map((item) => ({ ...item, text: 'Enviado' }))
  return frame(
    `Venda ${records.sale}`,
    settings,
    `<h1>Venda ${esc(records.sale)} ${badge(records.state)}</h1><div class="columns"><div>
${facts(records)}${actions(records.sale)}</div><div>
${answers('Atualizar registros', `/vendas/${records.sale}`)}${block('estornos', 'Solicitações de estorno', valued(records.refunds), 'Nenhuma solicitação.')}
${block('movimentos', 'Movimentos do saldo', valued(records.movements), 'Nenhum movimento.')}
${block('comprovantes', 'Comprovantes', receipts, 'Nenhum comprovante enviado.')}
${block('historico', 'Histórico', records.history, 'Nenhum registro.')}</div></div>`,
  )
}

function saleRow(records: SaleRecords): string {
  return `<tr><td><a href="/vendas/${esc(records.sale)}">${esc(records.sale)}</a></td>
<td>${esc(dayOf(records.date))}</td><td>${esc(money(records.cents))}</td>
<td>${states[records.state]}</td><td>${esc(records.note)}</td></tr>`
}

interface FoundSales {
  query: ListQuery
  /** Sales of this test, the only ones with details. */
  records: SaleRecords[]
  /** How many other sales the product found. */
  outside: number
}
const maxRows = 8

/** Result of a search. What the recording leaves out is counted, so that nothing looks missing. */
function resultCard({ records, outside }: FoundSales): string {
  const count = records.length + outside
  const title = `${count} ${count === 1 ? 'venda encontrada' : 'vendas encontradas'}`
  const rows = records.slice(-maxRows).map(saleRow).join('')
  const left = records.length - maxRows
  const notes = [
    left > 0 && `Outras vendas deste teste, que não cabem na tela: ${left}.`,
    outside > 0 && `Vendas de fora deste teste, sem detalhes na gravação: ${outside}.`,
    count === 0 && 'Nenhuma venda para mostrar.',
  ].flatMap((note) => (note ? [`<tr><td colspan="5">${esc(note)}</td></tr>`] : []))
  return `<section class="card" id="resultado"><h2>${esc(title)}</h2><table><thead><tr><th>Venda</th><th>Data</th>
<th>Valor</th><th>Situação</th><th>Observação</th></tr></thead><tbody>${rows}${notes.join('')}</tbody></table></section>`
}

/** The two searches of the product. Without a search the page shows no sale at all. */
export function listPage(settings: Frame, found?: FoundSales): string {
  const { search, from, to } = found?.query ?? { search: '', from: '', to: '' }
  const period = (name: string, label: string, value: string) =>
    `<label>${label}<input name="${name}" autocomplete="off" placeholder="dd/mm/aaaa" value="${esc(dayOf(value))}"></label>`
  const result = found
    ? resultCard(found)
    : '<section class="card" id="resultado"><p>Faça uma busca ou escolha um período.</p></section>'
  return frame(
    'Vendas',
    settings,
    `<h1>Vendas</h1><div class="card searches"><form class="line" action="/vendas">
<label>Buscar pela observação ou número<input name="busca" autocomplete="off" value="${esc(search)}"></label>
<button>Buscar</button></form><form class="line" action="/vendas">${period('de', 'Data inicial', from)}
${period('ate', 'Data final', to)}<button>Filtrar</button></form></div>
${result}`,
  )
}
