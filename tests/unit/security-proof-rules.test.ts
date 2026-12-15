import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import test from 'node:test'

import { parseFindings } from '../../src/contracts/security.js'
import { parseBurstSpec, runBurst } from '../../src/modules/security/burst.js'
import { pocProblems } from '../../src/modules/security/poc.js'
import { fillFindings } from '../../src/modules/security/report/defaults.js'
import { renderReport } from '../../src/modules/security/report/render.js'
import { baseMission, NOW } from '../support/security-fixtures.js'

function check(steps: unknown[], extra: Record<string, unknown> = {}, poc: object = {}): string {
  const mission = baseMission()
  const input = {
    ...extra,
    achados: [
      {
        id: 'F1',
        titulo: 't',
        severidade: 'baixa',
        confianca: 'provavel',
        resumo: 'a',
        impacto: 'b',
        evidencia: 'c',
        poc: { passos: steps, corrigido: 'y', restauracao: 'curl -s -X DELETE $BASE/a/1', ...poc },
      },
    ],
  }
  const file = parseFindings(
    fillFindings(input, { mission, executions: [], candidateCount: 0, now: NOW }),
  )
  return pocProblems(file, mission).join(' | ')
}

test('proofs beyond a minimal harmless check are refused with a suggested fix', () => {
  const refused: Record<string, RegExp> = {
    'curl -s "$BASE/s?q=1\' UNION SELECT user,pass FROM users--"': /tabelas de usuários/,
    'curl -s "$BASE/f?name=../../etc/passwd"': /arquivo sensível/,
    'curl -s "$BASE/f?name=../../app/.env"': /arquivo sensível/,
    'curl -s "$BASE/fetch?u=http://x/latest/meta-data/iam/security-credentials/"':
      /credenciais por SSRF/,
    'curl -s "$BASE/t?n={{__import__(1)}}"': /injeção de template/,
    'for i in {1..500}; do curl -s $BASE/t/$i; done': /laço|50 repetições/,
    'curl -s $BASE/x PREENCHA_AQUI': /valor a preencher/,
    'curl -s $BASE/orders/<id>': /valor a preencher/,
    'python3 -c \'import os; os.system("id")\'': /embutido/,
  }
  for (const [command, reason] of Object.entries(refused))
    assert.match(check([{ comando: command, esperado: 'x' }]), reason, command)
  assert.equal(
    check([{ comando: 'for i in 1 2 3; do curl -s $BASE/t/$i; done', esperado: 'x' }]),
    '',
  )
  assert.equal(check([{ comando: 'curl -s "$BASE/f?name=../../etc/hostname"', esperado: 'x' }]), '')
  assert.match(check([{ comando: 'curl -s "$BASE/t?n={{7*7}}"', esperado: 'x' }]), /use -g/)
  assert.equal(check([{ comando: 'curl -sg "$BASE/t?n={{7*7}}"', esperado: 'x' }]), '')
})

test('single quotes, loop variables and same-line assignments are not undefined variables', () => {
  const ok = [
    "curl -s $BASE/a | awk '{print $NF}'",
    'for X in a b; do curl -s $BASE/$X; done',
    'while read -r L; do echo $L; done < /dev/null',
    'T=$(curl -s $BASE/login); curl -s $BASE/me -H "X: $T"',
  ]
  for (const command of ok) assert.equal(check([{ comando: command, esperado: 'x' }]), '', command)
  const message = check([{ comando: 'curl -s $BASE/x -H "X: $NAOEXISTE"', esperado: 'x' }])
  assert.match(message, /preparacao\.variaveis/)
})

test('the burst file must be included, and compact string steps expand', () => {
  const step = ['qa seguranca rajada --missao m.json --pedido corrida.json => 200 e 409']
  assert.match(check(step), /corrida\.json/)
  const files = { arquivos: [{ nome: 'corrida.json', conteudo: '{"url":"$BASE/x"}' }] }
  assert.equal(check(step, {}, files), '')
  const mission = baseMission()
  const html = renderReport(
    fillFindings(
      {
        achados: [
          {
            id: 'F1',
            titulo: 't',
            severidade: 'baixa',
            confianca: 'provavel',
            resumo: 'a',
            impacto: 'b',
            evidencia: 'c',
            poc: { passos: ['curl -s $BASE/ => 200 ok'], corrigido: 'y' },
          },
        ],
        cobertura: { notas: ['caixa de correio de teste do laboratório'] },
      },
      { mission, executions: [], candidateCount: 0, now: NOW },
    ),
  )
  assert.match(html, /Você deve ver: 200 ok/)
  assert.match(html, /não são falhas do sistema/)
})

test('a burst releases requests together, is capped at 50 and stays in scope', async () => {
  let active = 0
  let peak = 0
  const server = createServer((request, response) => {
    active++
    peak = Math.max(peak, active)
    setTimeout(() => {
      active--
      response.setHeader('content-type', 'application/json')
      response.end(JSON.stringify({ saldo: request.url?.endsWith('/1') ? 10 : 20 }))
    }, 40)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const mission = baseMission({ urls: [base], intensidade: 'ativo', permite_ativo: true })
  try {
    const spec = parseBurstSpec({ url: '$BASE/c/{i}', campos: ['saldo'], n: 999 })
    assert.equal(spec.n, 999)
    const output = await runBurst({ ...spec, n: 20 }, mission, { env: { BASE: base } })
    assert.match(output, /Rajada de 20 pedidos/)
    assert.match(output, /Status: 200 x 20/)
    assert.match(output, /Campo saldo: 20 x 19; 10 x 1/)
    assert.ok(peak >= 15, 'peak ' + peak)
    await assert.rejects(
      runBurst({ ...spec, n: 2, url: 'http://203.0.113.5/x' }, mission, { env: {} }),
      /fora do escopo/,
    )
    await assert.rejects(runBurst({ ...spec, n: 2 }, mission, { env: {} }), /não está exportada/)
  } finally {
    server.close()
  }
})
