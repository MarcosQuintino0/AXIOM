import assert from 'node:assert/strict'
import { existsSync, mkdtempSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  browserScriptProblems,
  describeOutcome,
  parseBrowserScript,
  runBrowserCheck,
} from '../../src/modules/security/browser-check.js'
import { baseMission } from '../support/security-fixtures.js'

test('parseBrowserScript validates every step shape and clamps waits', () => {
  assert.throws(() => parseBrowserScript('x'), /objeto JSON/)
  assert.throws(
    () => parseBrowserScript({ inicio: 'http://x', passos: ['x'] }),
    /deve ser um objeto/,
  )
  assert.throws(
    () => parseBrowserScript({ inicio: 'http://x', passos: [{ acao: 'jump' }] }),
    /precisa de acao/,
  )
  assert.throws(
    () => parseBrowserScript({ inicio: 'http://x', passos: [{ acao: 'goto' }] }),
    /precisa de url/,
  )
  assert.throws(
    () => parseBrowserScript({ inicio: 'http://x', passos: [{ acao: 'fill', seletor: '#a' }] }),
    /precisa de valor/,
  )
  assert.throws(
    () =>
      parseBrowserScript({
        inicio: 'http://x',
        passos: Array.from({ length: 21 }, () => ({ acao: 'wait' })),
      }),
    /no máximo 20/,
  )
  const script = parseBrowserScript({
    inicio: 'http://x',
    passos: [
      { acao: 'wait', ms: 99_999 },
      { acao: 'wait', ms: -4 },
    ],
    captura: true,
    variaveis: ['A', 7, 'B'],
  })
  assert.deepEqual(
    script.passos.map((step) => step.ms),
    [5000, 0],
  )
  assert.equal(script.captura, true)
  assert.deepEqual(script.variaveis, ['A', 'B'])
  assert.deepEqual(parseBrowserScript({ inicio: 'http://x', passos: 3 }).passos, [])
})

test('a roteiro fills, clicks and captures with declared variables and reports bad steps', async () => {
  const server = createServer((_request, response) => {
    response.setHeader('content-type', 'text/html')
    response.end(
      '<input id="u"><button id="b" onclick="document.title=document.getElementById(\'u\').value">ok</button>',
    )
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  const port = typeof address === 'object' && address ? address.port : 0
  const base = `http://127.0.0.1:${port}`
  const mission = baseMission({ urls: [base], intensidade: 'ativo', permite_ativo: true })
  const evidenceDir = mkdtempSync(join(tmpdir(), 'qa-browser-'))
  try {
    const script = parseBrowserScript({
      inicio: '$BASE/',
      variaveis: ['NOME'],
      captura: true,
      passos: [
        { acao: 'fill', seletor: '#u', valor: '$NOME' },
        { acao: 'click', seletor: '#b' },
        { acao: 'fill', seletor: '#u', valor: '$FALTA' },
        { acao: 'fill', seletor: '#u', valor: '$SEMEXPORT' },
        { acao: 'wait', ms: 10 },
      ],
    })
    const withUndeclared = { ...script, variaveis: ['NOME', 'SEMEXPORT'] }
    const outcome = await runBrowserCheck(withUndeclared, mission, {
      env: { NOME: 'maria' },
      evidenceDir,
    })
    assert.ok(existsSync(join(evidenceDir, 'navegador.png')))
    assert.match(outcome.finalUrl, /127\.0\.0\.1/)
    assert.match(outcome.blocked.join(' '), /não está em "variaveis"/)
    assert.match(outcome.blocked.join(' '), /SEMEXPORT não está exportada/)
    assert.match(describeOutcome(outcome), /Captura de tela: .*navegador\.png/)
  } finally {
    server.close()
  }
})

test('a script that is not allowed for the mission never starts a browser', async () => {
  const mission = baseMission({ intensidade: 'passivo' })
  await assert.rejects(
    runBrowserCheck(parseBrowserScript({ inicio: '$BASE/' }), mission),
    /intensidade seguro/,
  )
  assert.match(
    describeOutcome({ finalUrl: '', blocked: [], dialogs: ['alert: x'], consoleErrors: 2 }),
    /\(não carregou\)[\s\S]*nenhuma[\s\S]*alert: x[\s\S]*Erros de console: 2/,
  )
  assert.deepEqual(
    browserScriptProblems(parseBrowserScript({ inicio: '$BASE/' }), baseMission()),
    [],
  )
})
