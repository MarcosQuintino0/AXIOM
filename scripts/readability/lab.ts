import { once } from 'node:events'
import { createServer } from 'node:http'

import { port } from '../../src/core/server.js'
import { digest } from '../../src/core/shared/hash.js'

// QA-23 in examples/validated-cycle.ts, with user actions instead of a precomputed total.
const page = `<!doctype html><html lang="pt-BR"><title>Comprovante de serviço</title>
<main><h1>Comprovante de serviço</h1><button id="start">Nova simulação</button>
<section hidden><label>Quantidade <input inputmode="numeric"></label>
<button id="calculate">Calcular</button><output aria-label="Total"></output></section></main>
<script>
document.querySelector('#start').onclick = () => {
  document.querySelector('section').hidden = false
  document.querySelector('input').value = ''
  document.querySelector('output').textContent = ''
}
document.querySelector('#calculate').onclick = () => {
  const units = Number(document.querySelector('input').value)
  document.querySelector('output').textContent = String((100 + 20) * units) + ' centavos'
}
</script></html>`

export type Choice =
  { action: 'click' | 'read'; label: string } | { action: 'fill'; label: string; value: string }

export const reference: Choice[] = [
  { action: 'click', label: 'Nova simulação' },
  { action: 'fill', label: 'Quantidade', value: '2' },
  { action: 'click', label: 'Calcular' },
  { action: 'read', label: 'Total' },
]
export const expected = '220 centavos'
export const observed = '240 centavos'
export const fixtureVersion = 'QA-23-ui-v1'
export const caseHash = digest(
  JSON.stringify({ page, reference, expected, observed, fixtureVersion }),
)

/** Only visible labels in the local fixture can be addressed by a reader. */
export function browserStep(choice: Choice) {
  const { action, label } = choice
  if (action === 'click') return { action, target: { role: 'button', name: label } }
  if (action === 'fill') return { action, target: { label }, value: choice.value }
  return { action: 'text', target: { label } }
}

/** Start an isolated copy of the synthetic billing example for one browser pass. */
export async function withLab<T>(run: (url: string) => Promise<T>) {
  const server = createServer((_request, response) => {
    response.setHeader('Content-Type', 'text/html; charset=utf-8')
    response.end(page)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    return await run('http://127.0.0.1:' + port(server))
  } finally {
    server.close()
  }
}
