import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { createServer as createTcp } from 'node:net'
import test from 'node:test'

import {
  browserScriptProblems,
  describeOutcome,
  parseBrowserScript,
  runBrowserCheck,
} from '../../src/modules/security/browser-check.js'
import { baseMission } from '../support/security-fixtures.js'

function portOf(server: { address(): unknown }): number {
  const address = server.address()
  return typeof address === 'object' && address !== null && 'port' in address
    ? Number(address.port)
    : 0
}

test('roteiro validation follows the intensity floor and expands $BASE before the scope check', () => {
  assert.throws(() => parseBrowserScript({}), /inicio/)
  assert.throws(
    () => parseBrowserScript({ inicio: 'http://x/', passos: [{ acao: 'fill' }] }),
    /seletor/,
  )
  const safe = baseMission({ intensidade: 'seguro' })
  const active = baseMission({ intensidade: 'ativo', permite_ativo: true })
  const foreign = parseBrowserScript({ inicio: 'http://evil.example/' })
  assert.match(browserScriptProblems(foreign, safe).join(' '), /fora do escopo/)
  assert.deepEqual(browserScriptProblems(parseBrowserScript({ inicio: '$BASE/p?q=1' }), safe), [])
  assert.deepEqual(browserScriptProblems(parseBrowserScript({ inicio: '${BASE}/p' }), safe), [])
  const passive = baseMission({ intensidade: 'passivo' })
  assert.match(
    browserScriptProblems(parseBrowserScript({ inicio: '$BASE/p' }), passive).join(' '),
    /seguro/,
  )
  const payload = parseBrowserScript({ inicio: '$BASE/p?q=<script>alert(1)</script>' })
  assert.match(browserScriptProblems(payload, safe).join(' '), /ativo/)
  assert.deepEqual(browserScriptProblems(payload, active), [])
  const click = parseBrowserScript({ inicio: '$BASE/', passos: [{ acao: 'click', seletor: 'a' }] })
  assert.match(browserScriptProblems(click, safe).join(' '), /fill e click/)
  assert.deepEqual(browserScriptProblems(click, active), [])
})

test('the browser records dialogs, blocks redirects and survives failing subresources', async () => {
  const dead = createTcp().listen(0, '127.0.0.1')
  await new Promise((resolve) => dead.once('listening', resolve))
  const deadPort = portOf(dead)
  dead.close()
  const server = createServer((request, response) => {
    if (request.url?.startsWith('/redir')) {
      response.writeHead(302, { location: 'http://evil.example/steal' })
      response.end()
    } else {
      response.setHeader('content-type', 'text/html')
      response.end(
        `<script>alert('qa-xss-1')</script><img src="http://127.0.0.1:${deadPort}/x.png"><p>ok</p>`,
      )
    }
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${portOf(server)}`
  const mission = baseMission({ urls: [base], intensidade: 'ativo', permite_ativo: true })
  try {
    const xss = await runBrowserCheck(parseBrowserScript({ inicio: base + '/p?q=1' }), mission)
    assert.deepEqual(xss.dialogs, ['alert: qa-xss-1'])
    assert.match(xss.finalUrl, /\/p\?q=1$/)
    assert.match(xss.blocked.join(' '), /127\.0\.0\.1:\d+\/x\.png/)
    const redirect = await runBrowserCheck(parseBrowserScript({ inicio: '$BASE/redir' }), mission)
    assert.match(redirect.blocked.join(' '), /tentou acessar http:\/\/evil\.example\/steal/)
    assert.match(describeOutcome(redirect), /Navegações bloqueadas/)
  } finally {
    server.close()
  }
})

test('no connection reaches an out-of-scope canary through any browser channel', async () => {
  let connections = 0
  const canary = createTcp(() => {
    connections++
  })
  await new Promise<void>((resolve) => canary.listen(0, '127.0.0.1', resolve))
  const out = `127.0.0.1:${portOf(canary)}`
  const page = `<!doctype html><title>t</title>
<script type="speculationrules">{"prefetch":[{"source":"list","urls":["http://${out}/spec"]}]}</script>
<link rel="prefetch" href="http://${out}/link"><link rel="preconnect" href="http://${out}">
<img src="http://${out}/img">
<script>
fetch('http://${out}/fetch').catch(() => {})
try { new WebSocket('ws://${out}/ws') } catch {}
const blob = new Blob(["try{new WebSocket('ws://${out}/w')}catch{};fetch('http://${out}/wf').catch(()=>{})"])
try { new Worker(URL.createObjectURL(blob)) } catch {}
try { new SharedWorker(URL.createObjectURL(blob)) } catch {}
navigator.sendBeacon('http://${out}/beacon', 'x')
</script>`
  const server = createServer((_request, response) => {
    response.setHeader('content-type', 'text/html')
    response.end(page)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${portOf(server)}`
  const mission = baseMission({ urls: [base], intensidade: 'ativo', permite_ativo: true })
  try {
    const outcome = await runBrowserCheck(
      parseBrowserScript({ inicio: '$BASE/', passos: [{ acao: 'wait', ms: 1500 }] }),
      mission,
    )
    assert.equal(connections, 0, 'the canary must never be contacted')
    assert.ok(outcome.blocked.length > 0, 'the attempts are recorded')
  } finally {
    server.close()
    canary.close()
  }
})
