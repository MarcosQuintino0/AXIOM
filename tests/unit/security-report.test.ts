import assert from 'node:assert/strict'
import test from 'node:test'

import type { SecurityMission } from '../../src/contracts/security.js'
import { parseFindings } from '../../src/contracts/security.js'
import {
  commandUrls,
  curlCommand,
  pocProblems,
  powershellCommand,
} from '../../src/modules/security/poc.js'
import { fillFindings } from '../../src/modules/security/report/defaults.js'
import { esc } from '../../src/modules/security/report/html.js'
import { renderReport } from '../../src/modules/security/report/render.js'
import { baseMission, NOW } from '../support/security-fixtures.js'

const XSS = '<script>alert(1)</script>'

function compact(overrides: Record<string, unknown> = {}) {
  return {
    achados: [
      {
        id: 'F1',
        titulo: 'Pedido de outra empresa legível ' + XSS,
        severidade: 'alta',
        confianca: 'confirmada',
        cwe: ['CWE-639'],
        componentes: [{ arquivo: 'src/orders.js', linha: 42 }],
        endpoints: ['GET /orders/:id'],
        resumo: 'Trocar o id mostra pedidos de outra empresa.',
        impacto: 'Leitura de dados de clientes de outras lojas.',
        evidencia: 'api_key = "sk_live_abcdef1234567890" retornado',
        poc: {
          passos: [
            {
              comando: 'curl -s -H "Authorization: Bearer $TOKEN_A" http://127.0.0.1:8088/orders/2',
              esperado: 'JSON do pedido 2',
            },
          ],
          corrigido: '403 Forbidden',
        },
        cadeia_com: ['F2'],
      },
      {
        id: 'F2',
        titulo: 'Cupom pode ser usado duas vezes',
        severidade: 'media',
        confianca: 'provavel',
        cwe: ['CWE-362'],
        resumo: 'Dois resgates simultâneos passam.',
        impacto: 'Desconto duplicado.',
        evidencia: 'uses_left lido e gravado sem trava',
        poc: {
          passos: [
            {
              comando: 'curl.exe -X POST http://127.0.0.1:8088/redeem',
              esperado: 'duas respostas 200',
            },
          ],
          corrigido: 'uma resposta 409',
        },
      },
    ],
    hipoteses_descartadas: [{ hipotese: 'SQLi em /search', motivo: 'consulta parametrizada' }],
    ...overrides,
  }
}

function complete(input: unknown) {
  return parseFindings(
    fillFindings(input, { mission: baseMission(), executions: [], candidateCount: 0, now: NOW }),
  )
}

test('a compact findings file is completed with class defaults and validated', () => {
  const file = complete(compact())
  const first = file.achados[0]!
  assert.match(first.categoria, /A01/)
  assert.match(first.por_que_importa, /pertence a outra pessoa/)
  assert.match(first.poc.restauracao, /dados de teste/)
  assert.equal(first.poc.resultado_vulneravel, 'JSON do pedido 2')
  assert.match(file.achados[1]!.correcao, /transação/)
  assert.equal(file.metricas.confirmados, 1)
})

test('invalid findings are rejected with their paths', () => {
  const broken = compact()
  delete (broken.achados[0] as Record<string, unknown>)['impacto']
  assert.throws(() => complete(broken), /achados\[0\]\.impacto/)
  const chain = compact()
  ;(chain.achados[0] as Record<string, unknown>)['cadeia_com'] = ['F9']
  assert.throws(() => complete(chain), /F9 não existe/)
})

test('the report escapes every dynamic value, masks secrets and uses no external resources', () => {
  const html = renderReport(complete(compact()))
  assert.ok(!html.includes(XSS))
  assert.ok(html.includes(esc(XSS)))
  assert.ok(!html.includes('abcdef1234567890'))
  assert.ok(!/<script/i.test(html.replace(esc(XSS), '')))
  assert.ok(!/\b(?:src|href)\s*=\s*["'](?:https?:)?\/\//i.test(html))
  assert.ok(!/url\(|@import|<link|<img|<iframe/i.test(html))
  for (const id of ['F1', 'F2']) assert.ok(html.includes('id="f-' + id + '"'))
  assert.match(html, /Glossário/)
  assert.match(html, /curl\.exe/)
  assert.match(html, /<svg role="img"/)
})

test('an empty report says that nothing was confirmed without claiming safety', () => {
  const html = renderReport(complete(compact({ achados: [] })))
  assert.match(html, /Nenhuma falha foi confirmada/)
  assert.match(html, /não prova que o sistema é seguro/)
})

test('proof commands must stay in scope and avoid destructive or high-volume commands', () => {
  const mission: SecurityMission = baseMission()
  const input = compact()
  const steps = (input.achados[0] as { poc: { passos: Record<string, string>[] } }).poc.passos
  steps.push(
    { comando: 'curl http://example.com/x', esperado: 'x' },
    { comando: 'for i in {1..5000}; do curl http://127.0.0.1:8088/; done', esperado: 'x' },
    { comando: 'rm -rf /', esperado: 'x' },
  )
  const problems = pocProblems(complete(input), mission)
  assert.equal(problems.length, 3)
  assert.ok(problems.some((item) => /fora do escopo/.test(item)))
  assert.deepEqual(pocProblems(complete(compact()), mission), [])
})

test('command helpers build curl and PowerShell variants and find addresses', () => {
  const request = {
    method: 'post',
    url: 'http://127.0.0.1:8088/x',
    headers: { 'X-A': '$TOKEN' },
    body: '{"a":1}',
  }
  assert.match(
    curlCommand(request),
    /^curl -sS -i -X POST -H "X-A: \$TOKEN" --data '\{"a":1\}' 'http:\/\/127\.0\.0\.1:8088\/x'$/,
  )
  assert.match(powershellCommand(request), /^Invoke-WebRequest -Method POST/)
  assert.deepEqual(commandUrls('curl http://a.test:1/x, https://b.test/y.'), [
    'http://a.test:1/x',
    'https://b.test/y',
  ])
})
