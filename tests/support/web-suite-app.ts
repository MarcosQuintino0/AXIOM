import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

interface Item {
  id: number
  name: string
  quantity: number
  category: string
}

const PAGE = `<!doctype html><html lang="pt-BR"><head><title>Itens</title></head><body>
<h1>Itens</h1>
<form id="form">
  <label>Nome <input name="name" required maxlength="40"></label>
  <label>Quantidade <input name="quantity" type="number" min="1" required></label>
  <label>Categoria <select name="category"><option>geral</option><option>extra</option></select></label>
  <button>Salvar</button>
</form>
<p role="status" id="status"></p>
<table><thead><tr><th>Nome</th><th>Quantidade</th><th>Categoria</th></tr></thead><tbody></tbody></table>
<script>
const form = document.getElementById('form')
const status = document.getElementById('status')
async function load() {
  const answer = await fetch('/api/items')
  if (!answer.ok) return (status.textContent = 'Falha ao carregar')
  const items = await answer.json()
  document.querySelector('tbody').replaceChildren(...items.map((item) => {
    const row = document.createElement('tr')
    for (const value of [item.name, item.quantity, item.category]) {
      const cell = document.createElement('td')
      cell.textContent = value
      row.append(cell)
    }
    return row
  }))
}
form.addEventListener('submit', async (event) => {
  event.preventDefault()
  status.textContent = ''
  const data = Object.fromEntries(new FormData(form))
  data.quantity = Number(data.quantity)
  const response = await fetch('/api/items', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data),
  })
  if (!response.ok) return (status.textContent = 'Não foi possível salvar')
  status.textContent = 'Item ' + (await response.json()).name + ' salvo'
  form.reset()
  await load()
})
load()
</script></body></html>`

async function body(request: IncomingMessage) {
  let text = ''
  for await (const chunk of request) text += String(chunk)
  return text
}

function answer(response: ServerResponse, status: number, value: unknown) {
  response.writeHead(status, { 'content-type': 'application/json' })
  response.end(JSON.stringify(value))
}

const escaped = (text: string) => text.replace(/[&<>"]/g, (char) => `&#${char.charCodeAt(0)};`)

function classicPage(items: Item[]) {
  const rows = items.map(
    (item) => `<tr><td>${escaped(item.name)}</td><td>${item.quantity}</td></tr>`,
  )
  return `<!doctype html><html lang="pt-BR"><head><title>Clássico</title></head><body>
<h1>Cadastro clássico</h1>
<form method="post" action="/classic">
  <label>Nome <input name="name" required></label>
  <label>Quantidade <input name="quantity" type="number" min="1" required></label>
  <button>Gravar</button>
</form>
<table><thead><tr><th>Nome</th><th>Quantidade</th></tr></thead><tbody>${rows.join('')}</tbody></table>
</body></html>`
}

/** A synthetic application: one form, one list and an in-memory JSON API. */
export async function startWebApp() {
  let items: Item[] = []
  let next = 1
  const server = createServer((request, response) => {
    void (async () => {
      const url = new URL(request.url ?? '/', 'http://local')
      if (url.pathname === '/api/items' && request.method === 'POST') {
        const item = { ...(JSON.parse(await body(request)) as Omit<Item, 'id'>), id: next++ }
        items.push(item)
        return answer(response, 201, item)
      }
      if (url.pathname === '/api/items' && request.method === 'DELETE') {
        items = items.filter((item) => item.name !== url.searchParams.get('name'))
        return answer(response, 200, {})
      }
      if (url.pathname === '/api/items') return answer(response, 200, items)
      if (url.pathname === '/classic') {
        if (request.method === 'POST') {
          const form = new URLSearchParams(await body(request))
          const quantity = Number(form.get('quantity'))
          items.push({ id: next++, name: form.get('name') ?? '', quantity, category: 'geral' })
          response.writeHead(303, { location: '/classic' })
          return response.end()
        }
        response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
        return response.end(classicPage(items))
      }
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
      response.end(PAGE)
    })()
  })
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready))
  const { port } = server.address() as AddressInfo
  return {
    url: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise<void>((done) => {
        server.closeAllConnections()
        server.close(() => done())
      }),
  }
}
