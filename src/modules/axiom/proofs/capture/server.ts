/* Local API and pages of the product for one capture. It lives only while the case runs. */
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { once } from 'node:events'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'

import { isRecord } from '../../../../context/safety.js'
import { port } from '../../../../core/server.js'
import type { LabReader, Sale } from '../../missions/model.js'
import type { Batch } from './gate.js'
import type { CaptureExchange, ExchangeFields } from './model.js'
import { listPage, type ListQuery, newSalePage, salePage } from './page.js'
import { listedOf, publicText, recordsOf } from './records.js'

/** Header that only the browser of this capture sends. It never appears in an address. */
export const accessHeader = 'x-captura'
const maxBody = 8192

interface Answer {
  status: number
  type: 'html' | 'json'
  body: string
  nonce?: string
  request?: ExchangeFields
  response: ExchangeFields
}

const json = (status: number, response: ExchangeFields, request?: ExchangeFields): Answer => ({
  status,
  type: 'json',
  body: JSON.stringify(response),
  response,
  ...(request && { request }),
})
const refusal = (status: number, mensagem: string) => json(status, { mensagem })

function sameText(expected: string, received: unknown): boolean {
  if (typeof received !== 'string') return false
  const [left, right] = [Buffer.from(expected), Buffer.from(received)]
  return left.length === right.length && timingSafeEqual(left, right)
}

async function bodyOf(request: IncomingMessage): Promise<unknown> {
  request.setEncoding('utf8')
  let text = ''
  for await (const chunk of request) {
    text += String(chunk)
    if (text.length > maxBody) return undefined
  }
  try {
    const value: unknown = JSON.parse(text)
    return value
  } catch {
    return undefined
  }
}

interface Submission {
  ticket: string
  index: number
  fields: ExchangeFields
}
/** Read the closed format of the forms. Anything else is refused. */
function submissionOf(value: unknown): Submission | undefined {
  if (!isRecord(value) || Object.keys(value).length !== 3) return undefined
  const { envio, pedido, campos } = value
  if (typeof envio !== 'string' || !Number.isInteger(pedido) || !isRecord(campos)) return undefined
  const fields: Record<string, string | number> = {}
  for (const [name, field] of Object.entries(campos)) {
    if (typeof field !== 'string' && typeof field !== 'number') return undefined
    fields[name] = field
  }
  return { ticket: envio, index: Number(pedido), fields }
}

const isoDay = (text: string) => {
  const day = text.split('/').reverse().join('-')
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : ''
}

export class ProductServer {
  readonly token = randomBytes(32).toString('base64url')
  /** Requests of the page since the last `drain`. */
  private exchanges: CaptureExchange[] = []
  private batch: Batch | undefined
  private address = ''
  private readonly server: Server

  constructor(
    private readonly reader: LabReader,
    private readonly version: string,
    /** Sales with a receipt of this execution. No page shows any other. */
    private readonly owned: ReadonlySet<string>,
  ) {
    this.server = createServer((request, response) => {
      this.serve(request, response).catch(() => response.destroy())
    })
    this.server.maxConnections = 32
    this.server.requestTimeout = 10_000
  }
  get origin(): string {
    return this.address
  }
  async start(): Promise<void> {
    this.server.listen(0, '127.0.0.1')
    await once(this.server, 'listening')
    this.address = `http://127.0.0.1:${port(this.server)}`
  }
  close(): void {
    this.batch = undefined
    this.server.close()
    this.server.closeAllConnections()
  }
  /** Accept the requests of one step, or none. */
  open(batch: Batch | undefined): void {
    this.batch = batch
  }
  drain(): CaptureExchange[] {
    const { exchanges } = this
    this.exchanges = []
    return exchanges
  }

  /** Only the browser of this capture, on this exact address, is answered. */
  private admits({ headers, method }: IncomingMessage): boolean {
    if (!sameText(this.token, headers[accessHeader])) return false
    if (`http://${headers.host}` !== this.address) return false
    if (method === 'GET') return true
    const typed = headers['content-type']?.startsWith('application/json') === true
    return method === 'POST' && typed && headers.origin === this.address
  }
  private async serve(request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (!this.admits(request)) {
      response.writeHead(403, { Connection: 'close' }).end()
      return
    }
    const started = new Date()
    const url = new URL(request.url ?? '/', this.address)
    const answer =
      request.method === 'POST'
        ? await this.submit(url.pathname, await bodyOf(request))
        : this.show(url)
    this.exchanges.push({
      method: request.method === 'POST' ? 'POST' : 'GET',
      path: answer.status === 404 ? '(endereço desconhecido)' : url.pathname,
      status: answer.status,
      started: started.toISOString(),
      ms: Date.now() - started.getTime(),
      request: answer.request ?? {},
      response: answer.response,
    })
    this.reply(response, answer)
  }
  private reply(response: ServerResponse, { status, type, body, nonce = '' }: Answer): void {
    // The caption of the recording is drawn with style attributes. Scripts still need the nonce.
    const styles = `style-src 'nonce-${nonce}'; style-src-attr 'unsafe-inline'; `
    const own = nonce && `script-src 'nonce-${nonce}'; ${styles}`
    response
      .writeHead(status, {
        'Content-Type': type === 'html' ? 'text/html; charset=utf-8' : 'application/json',
        'Content-Security-Policy': `default-src 'none'; ${own}img-src data:; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`,
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
        'X-Content-Type-Options': 'nosniff',
        'Cross-Origin-Resource-Policy': 'same-origin',
      })
      .end(body)
  }

  private async submit(path: string, body: unknown): Promise<Answer> {
    const sent = submissionOf(body)
    const { batch } = this
    if (!sent || !batch || !sameText(batch.ticket, sent.ticket))
      return refusal(403, 'Pedido recusado: não pertence à ação em andamento.')
    if (!batch.accepts(sent.index, path, sent.fields))
      return refusal(409, 'Pedido recusado: diferente da ação em andamento ou repetido.')
    try {
      const receipt = await batch.arrive(sent.index)
      const { sale, text, time } = receipt
      return json(200, { venda: sale, mensagem: publicText(text), horario: time }, sent.fields)
    } catch {
      return json(502, { mensagem: 'O sistema não respondeu a este pedido.' }, sent.fields)
    }
  }

  private show(url: URL): Answer {
    const nonce = randomBytes(18).toString('base64url')
    const frame = { version: this.version, ticket: this.batch?.ticket ?? '', nonce }
    const page = (
      body: string,
      response: ExchangeFields,
      request: ExchangeFields = {},
    ): Answer => ({
      status: 200,
      type: 'html',
      body,
      nonce,
      request,
      response,
    })
    if (url.pathname === '/vendas/nova') return page(newSalePage(frame), {})
    if (url.pathname === '/vendas') {
      const asked = this.list(url.searchParams)
      if (!asked) return page(listPage(frame), {})
      const { own, fields } = listedOf(asked.found, this.owned)
      const records = own.map((sale) => recordsOf(this.reader, sale))
      const list = { query: asked.query, records, outside: fields.deOutrosTestes }
      return page(listPage(frame, list), fields, asked.request)
    }
    const id = /^\/vendas\/(V-\d{1,12})$/.exec(url.pathname)?.[1]
    const sale = id !== undefined && this.owned.has(id) ? this.reader.sale(id) : undefined
    if (!sale) return refusal(404, 'Página inexistente.')
    const records = recordsOf(this.reader, sale)
    return page(salePage(frame, records), {
      venda: records.sale,
      situacao: records.state === 'paid' ? 'paga' : 'cancelada',
      saldoCentavos: records.balance,
      estornos: records.refunds.length,
      movimentosDeSaida: records.movements.filter((item) => item.cents < 0).length,
      comprovantes: records.receipts.length,
      observacao: records.note,
    })
  }
  /** Run the search that the person typed, with the behaviour of the installed version. */
  private list(
    params: URLSearchParams,
  ): { query: ListQuery; found: Sale[]; request: ExchangeFields } | undefined {
    const search = (params.get('busca') ?? '').slice(0, 1000)
    const [from, to] = [isoDay(params.get('de') ?? ''), isoDay(params.get('ate') ?? '')]
    if (search)
      return {
        query: { search: publicText(search), from: '', to: '' },
        found: this.reader.search(search),
        request: { busca: publicText(search) },
      }
    if (from && to)
      return {
        query: { search, from, to },
        found: this.reader.salesBetween(from, to),
        request: { de: from, ate: to },
      }
    return undefined
  }
}
