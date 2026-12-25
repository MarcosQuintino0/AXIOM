import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { compareBehavior } from '../../src/modules/performance/screen/behavior/index.js'
import { parseMeasureScript } from '../../src/modules/performance/screen/script.js'
import { requireBrowser } from '../support/performance-screen.js'

test('the loading screen is read after the rest of the page, whatever the speed of each version', async (t) => {
  if (!(await requireBrowser(t))) return
  let otherPartMs = 0
  let loadingText = 'Carregando'
  const server = createServer((request, response) => {
    const send = (type: string, body: string) => {
      response.writeHead(200, { 'content-type': type })
      response.end(body)
    }
    if (request.url === '/api/items') return send('application/json', '["Item"]')
    if (request.url === '/api/agenda')
      return void setTimeout(() => send('application/json', '["Agenda"]'), otherPartMs)
    send(
      'text/html; charset=utf-8',
      `<!doctype html><title>Lista</title><p id="items" class="wait">${loadingText}</p>
<p id="agenda" class="wait">Carregando agenda</p><script>
for (const part of ['items', 'agenda'])
  fetch('/api/' + part).then((r) => r.json()).then(([text]) => {
    const target = document.getElementById(part)
    target.textContent = text
    target.className = 'done'
  })
</script>`,
    )
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const dir = mkdtempSync(join(tmpdir(), 'qa-behavior-'))
  t.after(() => {
    server.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const origem = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const run = (changedText: string) =>
    compareBehavior({
      environment: { nome: 'local', origem, local: true, permitir: [] },
      script: parseMeasureScript({
        nome: 'Lista',
        caminho: '/',
        pronto: '#items.done',
        conferir: [],
        estados: [
          { nome: 'API lenta', api: 'GET /api/items', atraso_ms: 300, esperar: '#items.wait' },
        ],
      }),
      steps: [],
      secrets: [],
      evidenceDir: dir,
      timeoutMs: 10_000,
      serve: (versao, read) => {
        // The other part answers after the declared delay in one version and before it in the other.
        otherPartMs = versao === 'alterada' ? 1_500 : 0
        loadingText = versao === 'alterada' ? changedText : 'Carregando'
        return read()
      },
    })

  const same = await run('Carregando')
  assert.deepEqual(same.problemas, [])
  assert.deepEqual(same.reprovam, [])
  const changed = await run('Aguarde')
  assert.ok(changed.reprovam.some((item) => item.situacao === 'estado: API lenta'))
})
