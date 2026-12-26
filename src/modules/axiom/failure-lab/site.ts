import { esc } from '../design/html.js'
import type { BaseName, Laboratory, LabReader, LabRequest, Sale } from '../missions/model.js'
import { money } from '../missions/money.js'
import type { ScreenRevision, TestSpec, Truth } from './model.js'

/** Reserved name that never resolves. The browser only reaches it by interception. */
export const siteOrigin = 'http://mercado-demo.invalid'

export interface SiteRequest {
  method: string
  path: string
  query: URLSearchParams
  form: URLSearchParams
}

/** System colours only, because this page belongs to the fictional product and not to the panel. */
const styles = `body{font:16px system-ui;margin:0;background:Canvas;color:CanvasText}
header{border-bottom:3px solid;padding:16px 32px;font-weight:600}
main{max-width:720px;margin:32px auto;border:1px solid GrayText;padding:24px 32px;border-radius:8px}
dl{display:grid;grid-template-columns:200px 1fr;gap:12px}dt{color:GrayText}dd{margin:0}
form{margin-top:20px;display:flex;gap:12px;align-items:end}label{display:grid;gap:4px;flex:1}
input{padding:8px;font:inherit}button{padding:9px 16px;font:inherit}`

const page = (title: string, bodyHtml: string) =>
  `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>${esc(title)}</title>
<style>${styles}</style><header>Mercado Demo</header><main><h1>${esc(title)}</h1>${bodyHtml}</main></html>`
const names = (field: string, label: string) => `data-testid="${field}" data-label="${esc(label)}"`
const line = (field: string, label: string, text: string) =>
  `<dt>${esc(label)}</dt><dd ${names(field, label)}>${esc(text)}</dd>`
const button = (field: string, label: string) =>
  `<button ${names(field, label)}>${esc(label)}</button>`
const input = (field: string, name: string, label: string, value: string) =>
  `<label>${esc(label)}<input ${names(field, label)} name="${name}" value="${esc(value)}"></label>`

const balanceOf = (lab: LabReader, sale: Sale) =>
  lab.movements(sale.id).reduce((total, movement) => total + movement.cents, 0)

/** The synthetic product as a person sees it. Every value comes from the laboratory. */
export class Site {
  private writes = 0
  constructor(
    private readonly lab: Laboratory,
    private readonly base: BaseName,
    private readonly screen: ScreenRevision,
    /** Unique for each run, because the laboratory never applies the same key twice. */
    private readonly key: string,
  ) {}

  /** Apply one write of the closed list of the laboratory. */
  act(request: LabRequest) {
    return this.lab.execute(this.base, { ...request, key: `${this.key}-${++this.writes}` })
  }
  /** Page for a request, or undefined when the product has no such address. */
  async answer(request: SiteRequest): Promise<string | undefined> {
    if (request.path === '/pedidos') return this.orders(request.query.get('busca') ?? '')
    const [, id = '', action = ''] = /^\/vendas\/(V-\d+)(?:\/([a-z]+))?$/.exec(request.path) ?? []
    const reader = this.lab.reader(this.base)
    if (!reader.sale(id)) return undefined
    if (request.method === 'POST' && !(await this.submit(id, action, request.form)))
      return undefined
    const sale = reader.sale(id)
    return sale && this.sale(sale)
  }
  private async submit(sale: string, action: string, form: URLSearchParams) {
    if (action === 'cancelar') await this.act({ kind: 'cancel-sale', sale })
    else if (action === 'observacao')
      await this.act({ kind: 'edit-note', sale, note: form.get('nota') ?? '' })
    else return false
    return true
  }
  private sale(sale: Sale) {
    const balance = money(balanceOf(this.lab.reader(this.base), sale))
    const address = '/vendas/' + sale.id
    return page(
      'Venda ' + sale.id,
      `<dl>${line('situacao-venda', 'Situação', sale.state === 'paid' ? 'Paga' : 'Cancelada')}
${line('valor-pago', 'Valor pago', money(sale.cents))}
${line('desconto-aplicado', 'Desconto', money(0))}
${line(this.screen === 41 ? 'saldo-venda' : 'saldo-atual', 'Saldo da venda', balance)}
${line('observacao-salva', 'Observação', sale.note)}</dl>
<form method="post" action="${address}/observacao">
${input('observacao', 'nota', 'Nova observação', sale.note)}
${button('salvar-observacao', 'Salvar observação')}</form>
<form method="post" action="${address}/cancelar">
${button('cancelar-venda', 'Cancelar venda')}</form>`,
    )
  }
  private orders(text: string) {
    const found = this.lab.reader(this.base).search(text)
    const rows = found.map((sale) => `<li>${esc(sale.id)} · ${esc(sale.note)}</li>`).join('')
    const count = names('pedidos-encontrados', 'Pedidos encontrados')
    return page(
      'Pedidos',
      `<form action="/pedidos">${input('texto-busca', 'busca', 'Buscar pela observação', text)}
${button('buscar-pedidos', 'Buscar')}</form>
<p>Pedidos encontrados: <strong ${count}>${found.length}</strong></p><ul>${rows}</ul>`,
    )
  }
}

const compared = (subject: string, expected: string, observed: string): Truth => ({
  subject,
  expected,
  observed,
  matches: expected === observed,
})

/** Compare the approved rule with the records and answers of the product, without the screen. */
export function readTruth(kind: TestSpec['truth'], lab: LabReader, id: string, typed: string) {
  const sale = lab.sale(id)
  if (!sale) throw new Error('Unknown sale: ' + id)
  if (kind === 'note') return compared(`Observação gravada na venda ${id}`, typed, sale.note)
  if (kind === 'balance') {
    // The rule: a confirmed refund gives the whole payment back.
    const due = lab.refunds(sale.payment).length > 0 ? 0 : sale.cents
    return compared(`Movimentos da venda ${id}`, money(due), money(balanceOf(lab, sale)))
  }
  const byRule = lab
    .salesBetween('0000-01-01', '9999-12-31')
    .filter((item) => item.note.toLowerCase().includes(typed.toLowerCase()))
  const subject = `Resposta da busca por "${typed}", sem a tela`
  return compared(subject, String(byRule.length), String(lab.search(typed).length))
}
