import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import test, { type TestContext } from 'node:test'

import { captureScreen } from '../../src/modules/performance/screen/capture.js'
import { parseScreenScript } from '../../src/modules/performance/screen/script.js'
import { requireBrowser } from '../support/performance-screen.js'

/**
 * `?n=12` makes that many calls one after the other. `before` slow calls are started first, so the
 * measured one, the first to finish, sits in the middle of the list.
 */
const PAGE = `<p></p><script>
const query = new URLSearchParams(location.search)
const call = (name) => fetch('/api/v1/orders?' + name).then((r) => r.text())
const slow = []
for (let i = 0; i < Number(query.get('before')); i++) slow.push(call('slow=' + i))
;(async () => {
  for (let i = 0; i < Number(query.get('n')); i++) await call('i=' + i)
  await Promise.all(slow)
  document.querySelector('p').textContent = 'ok'
})()
</script>`

async function site(t: TestContext) {
  const server = createServer((request, response) => {
    const url = request.url!
    if (url.startsWith('/api/')) {
      const delay = url.includes('slow=') ? 700 : url.endsWith('?i=0') ? 120 : 5
      return void setTimeout(() => response.end('[1]'), delay)
    }
    response.setHeader('content-type', 'text/html')
    response.end(PAGE)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

function capture(origin: string, query: string) {
  const script = parseScreenScript({
    nome: 'Pedidos > Lista',
    api: 'GET /api/v1/orders',
    caminho: '/pedidos?' + query,
    visitas: 1,
    pronto: 'p:not(:empty)',
  })
  return captureScreen({
    environment: { nome: 'local', origem: origin, local: true, permitir: [] },
    script,
    steps: [],
    secrets: [],
    api: origin,
    gapMs: 0,
    timeoutMs: 15_000,
  })
}

for (const [name, query] of [
  ['5 calls', 'n=5'],
  ['9 calls', 'n=9'],
  ['12 calls', 'n=12'],
  ['30 calls', 'n=30'],
  ['the measured call in the middle of 16', 'before=5&n=11'],
] as const)
  test(`the print shows the time of the measured call with ${name}`, async (t) => {
    if (!(await requireBrowser(t))) return
    const origin = await site(t)
    const taken = await capture(origin, query)
    assert.ok(taken.marca, 'the measured time is not in the picture')
    // Below the header of the list and above the status bar.
    assert.ok(taken.marca.y > 180 && taken.marca.y + taken.marca.altura < 280)
  })
