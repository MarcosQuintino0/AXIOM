import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import test from 'node:test'

import {
  browserScriptProblems,
  describeOutcome,
  parseBrowserScript,
  runBrowserCheck,
} from '../../src/modules/security/browser-check.js'
import { baseMission } from '../support/security-fixtures.js'

test('roteiro validation refuses bad steps, foreign urls and active steps in passive missions', () => {
  assert.throws(() => parseBrowserScript({}), /inicio/)
  assert.throws(
    () => parseBrowserScript({ inicio: 'http://x/', passos: [{ acao: 'fill' }] }),
    /seletor/,
  )
  const mission = baseMission()
  const foreign = parseBrowserScript({ inicio: 'http://evil.example/' })
  assert.match(browserScriptProblems(foreign, mission).join(' '), /fora do escopo/)
  const active = parseBrowserScript({
    inicio: 'http://127.0.0.1:8088/',
    passos: [{ acao: 'click', seletor: 'a' }],
  })
  assert.match(
    browserScriptProblems(active, baseMission({ intensidade: 'passivo' })).join(' '),
    /passivo/,
  )
  assert.deepEqual(browserScriptProblems(active, mission), [])
})

test('the browser blocks foreign redirects and records dialogs without contacting the outside', async () => {
  const server = createServer((request, response) => {
    if (request.url?.startsWith('/redir')) {
      response.writeHead(302, { location: 'http://evil.example/steal' })
      response.end()
    } else {
      response.setHeader('content-type', 'text/html')
      response.end(`<script>alert('qa-xss-1')</script><p>ok ${request.url ?? ''}</p>`)
    }
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const mission = baseMission({ urls: [base] })
  try {
    const xss = await runBrowserCheck(parseBrowserScript({ inicio: base + '/p?q=1' }), mission)
    assert.deepEqual(xss.dialogs, ['alert: qa-xss-1'])
    assert.match(xss.finalUrl, /\/p\?q=1$/)
    const redirect = await runBrowserCheck(parseBrowserScript({ inicio: base + '/redir' }), mission)
    assert.match(redirect.blocked.join(' '), /tentou acessar http:\/\/evil\.example\/steal/)
    assert.match(describeOutcome(redirect), /Navegações bloqueadas/)
  } finally {
    server.close()
  }
})
