import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'

import { compareBehavior } from '../../src/modules/performance/screen/behavior/index.js'
import { readVersion } from '../../src/modules/performance/screen/behavior/read.js'
import { parseMeasureScript } from '../../src/modules/performance/screen/script.js'
import { requireBrowser } from '../support/performance-screen.js'

const page = (broken: boolean) => `<!doctype html><title>Lista</title>
<h1>Lista</h1><p id="hora"></p><ul></ul><button>Somar</button><output></output>
<script>
  hora.textContent = 'Gerado às ' + performance.timeOrigin
  async function load() {
    const answer = await fetch('/api/items?b=2&a=1')
    if (!answer.ok) { ${broken ? '' : `document.body.insertAdjacentHTML('beforeend', '<p role="alert">Falhou</p>')`}; return }
    const items = await answer.json()
    document.querySelector('ul').innerHTML = items.map((n) => '<li>Item ' + n + '</li>').join('')
    document.body.dataset.ready = '1'
  }
  document.querySelector('button').onclick = () => { document.querySelector('output').textContent = 'Soma 3' }
  setTimeout(() => document.body.insertAdjacentHTML('beforeend', '<aside>Aviso tardio</aside>'), 1500)
  load()
</script>`

// Each case owns its server and evidence folder, and most of the time is spent waiting.
describe('screen behaviour in a real browser', { concurrency: 2 }, () => {
  it('a browser comparison catches a lost error message and nothing else', async (t) => {
    if (!(await requireBrowser(t))) return
    let broken = false
    const writes: string[] = []
    const server = createServer((request, response) => {
      if (request.method !== 'GET') writes.push(request.url!)
      const api = request.url!.startsWith('/api/')
      response.writeHead(200, {
        'content-type': api ? 'application/json' : 'text/html; charset=utf-8',
      })
      response.end(api ? '[1,2]' : page(broken))
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const dir = mkdtempSync(join(tmpdir(), 'qa-behavior-'))
    t.after(() => {
      server.close()
      rmSync(dir, { recursive: true, force: true })
    })
    const origem = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    const script = parseMeasureScript({
      nome: 'Lista',
      caminho: '/',
      pronto: 'body[data-ready]',
      conferir: [{ nome: 'soma', passos: [{ clicar: 'button' }] }],
      estados: [{ nome: 'erro', api: 'GET /api/items', status: 500, esperar: 'h1' }],
    })
    const run = (change: boolean) =>
      compareBehavior({
        environment: { nome: 'local', origem, local: true, permitir: [] },
        script,
        steps: [],
        secrets: [],
        evidenceDir: dir,
        timeoutMs: 10_000,
        serve: (versao, read) => {
          broken = change && versao === 'alterada'
          return read()
        },
      })

    const lost = await run(true)
    // Everything but the broken state passes, with the clock left out and the late notice read.
    assert.equal(lost.roteiro_completo, true)
    assert.ok(lost.instaveis.length > 0)
    assert.ok(lost.reprovam.every((item) => item.situacao === 'estado: erro'))
    assert.ok(lost.reprovam.some((item) => item.original.includes('Falhou')))
    assert.ok(lost.imagens.every((item) => existsSync(join(dir, item.arquivo))))
    assert.deepEqual(writes, [])
  })

  it('a page made by the server needs no "estados" and an ambiguous click is explained', async (t) => {
    if (!(await requireBrowser(t))) return
    const server = createServer((_request, response) => {
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
      response.end('<!doctype html><title>Lista</title><ul><li>A</li><li>B</li></ul>')
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const dir = mkdtempSync(join(tmpdir(), 'qa-behavior-'))
    t.after(() => {
      server.close()
      rmSync(dir, { recursive: true, force: true })
    })
    const origem = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    const input = (clicar: string) => ({
      environment: { nome: 'local', origem, local: true, permitir: [] },
      script: parseMeasureScript({
        nome: 'Lista',
        caminho: '/',
        pronto: 'li',
        conferir: [{ nome: 'abrir', passos: [{ clicar }] }],
      }),
      steps: [],
      secrets: [],
      timeoutMs: 10_000,
    })

    // One reading names the failing step; what a failure does to the verdict is compared elsewhere.
    const ambiguous = await readVersion(input('li'))
    const failures = ambiguous.situacoes.flatMap((item) => item.falhas)
    assert.match(failures.join(), /aponta 2 elementos.*nth=0/)
    const exact = await compareBehavior({
      ...input('li >> nth=0'),
      evidenceDir: dir,
      serve: (_versao, read) => read(),
    })
    assert.equal(exact.leitura_confiavel, true)
    assert.equal(exact.roteiro_completo, true)
    assert.equal(exact.sem_chamadas_de_dados, true)
  })
})
