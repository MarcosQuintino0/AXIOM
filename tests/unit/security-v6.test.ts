import assert from 'node:assert/strict'
import test from 'node:test'

import { parseFindings } from '../../src/contracts/security.js'
import { pocProblems } from '../../src/modules/security/poc.js'
import { portableBurstScript } from '../../src/modules/security/report/burst-script.js'
import { fillFindings } from '../../src/modules/security/report/defaults.js'
import { proofScript } from '../../src/modules/security/report/proofs.js'
import { renderReport } from '../../src/modules/security/report/render.js'
import { baseMission, NOW } from '../support/security-fixtures.js'

interface Options {
  restauracao?: string
  sem?: string
  files?: { nome: string; conteudo: string }[]
  mission?: ReturnType<typeof baseMission>
  resumo?: string
}

function build(steps: string[], options: Options = {}) {
  const mission = options.mission ?? baseMission()
  const poc: Record<string, unknown> = {
    passos: steps.map((item) => ({ comando: item, esperado: 'x' })),
    corrigido: 'y',
    arquivos: options.files ?? [],
  }
  if (options.sem) poc['sem_alteracao_persistente'] = options.sem
  if (options.restauracao) poc['restauracao'] = options.restauracao
  const input = {
    achados: [
      {
        id: 'F1',
        titulo: 't',
        severidade: 'baixa',
        confianca: 'provavel',
        resumo: options.resumo ?? 'a',
        impacto: 'b',
        evidencia: 'c',
        poc,
      },
    ],
  }
  const context = { mission, executions: [], candidateCount: 0, now: NOW, sources: ['/src/app'] }
  return { file: parseFindings(fillFindings(input, context)), mission }
}

function check(steps: string[], options: Options = {}): string {
  const { file, mission } = build(steps, options)
  return pocProblems(file, mission).join(' | ')
}

const RESET = 'curl -s -X DELETE $BASE/a/1'

test('every spelling of a mutating request demands a runnable restoration', () => {
  const active = baseMission({ intensidade: 'ativo', permite_ativo: true })
  const mutating = [
    "curl -s $BASE/a -d'a=1'",
    'curl -sd a=1 $BASE/a',
    'curl -s -F"a=b" $BASE/a',
    'curl -s --json \'{"a":1}\' $BASE/a',
    'curl -s --data-raw x $BASE/a',
    'M=POST; curl -s -X "$M" $BASE/a',
    'curl -s -X PATCH $BASE/a',
    'iwr -Uri $BASE/a -Method Post -MaximumRedirection 0',
    'iwr -Uri $BASE/a -Body "x" -MaximumRedirection 0',
  ]
  for (const command of mutating) {
    const files = command.includes('up.txt') ? [{ nome: 'up.txt', conteudo: 'x' }] : []
    const text = check([command], { mission: active, files })
    assert.match(text, /executável/, command)
    assert.equal(check([command], { mission: active, files, restauracao: RESET }), '', command)
  }
  assert.equal(check(['curl -s $BASE/a'], { mission: active }), '')
  assert.equal(check(['curl -s -X POST $BASE/login -d a=1'], { mission: active }), '')
})

test('free text is not a restoration; a stated reason or a mission reset command is', () => {
  const active = baseMission({ intensidade: 'ativo', permite_ativo: true })
  const step = ['curl -s -X POST $BASE/a -d a=1']
  assert.match(check(step, { mission: active, restauracao: 'apague o pedido' }), /executável/)
  assert.equal(check(step, { mission: active, sem: 'o dado de teste some no reset' }), '')
  const reset = baseMission({
    intensidade: 'ativo',
    permite_ativo: true,
    comando_reset: 'sh reset-lab.sh',
  })
  assert.equal(check(step, { mission: reset, restauracao: 'sh reset-lab.sh' }), '')
  assert.match(
    check(step, { mission: active, restauracao: 'curl -s http://evil.example/x' }),
    /fora do escopo/,
  )
})

test('rajada with a mutating method and navegador clicks also need a restoration', () => {
  const active = baseMission({ intensidade: 'ativo', permite_ativo: true, rajada_max: 5 })
  const pedido = { nome: 'p.json', conteudo: '{"url":"$BASE/a","method":"POST","n":2}' }
  const rajada = 'qa seguranca rajada --missao m.json --pedido p.json'
  assert.match(check([rajada], { mission: active, files: [pedido] }), /executável/)
  const roteiro = {
    nome: 'r.json',
    conteudo: JSON.stringify({
      inicio: '$BASE/a',
      passos: [{ acao: 'click', seletor: '#b' }],
      variaveis: [],
    }),
  }
  const browser = 'qa seguranca navegador --missao m.json --roteiro r.json'
  assert.match(check([browser], { mission: active, files: [roteiro] }), /executável/)
})

test('curl globs, last --max-redirs and file-writing flags are handled', () => {
  assert.match(check(['curl -s "$BASE/a[1-3]"']), /use -g/)
  assert.equal(check(['curl -sg "$BASE/a[1-3]"']), '')
  assert.equal(check(['curl -s --max-redirs 5 --max-redirs 0 $BASE/a']), '')
  assert.notEqual(check(['curl -sL --max-redirs 0 --max-redirs 5 $BASE/a']), '')
  assert.notEqual(check(['curl -s -w "%output{x.txt}" $BASE/a']), '')
  assert.notEqual(check(['curl -s --data-urlencode "n@/etc/passwd" $BASE/a']), '')
})

test('powershell forms with spaced hash literals and member access pass', () => {
  const good = [
    "iwr -Uri $BASE/a -Headers @{ 'X-A' = 'b'; 'X-B' = 'c' } -MaximumRedirection 0 -UseBasicParsing",
    '$r = iwr -Uri $BASE/a -MaximumRedirection 0; $r.StatusCode',
    '(iwr -Uri $BASE/a -MaximumRedirection 0).StatusCode',
  ]
  for (const command of good) assert.equal(check([command]), '', command)
})

test('text tools that write, execute or read outside the folder are refused', () => {
  for (const command of [
    'sort -o out.txt a.txt',
    'date -s "2020-01-01"',
    'uniq a.txt b.txt',
    "sed 's/a/b/w x.txt' a.txt",
    'cat ../../etc/hostname',
    'cat /etc/passwd',
    'grep -r secret /home',
  ])
    assert.notEqual(check([command]), '', command)
  assert.equal(check(["grep -o 'a' a.txt | sort | uniq | head -3"]), '')
})

test('variables are checked only on the right-hand side of an assignment', () => {
  assert.equal(check(['ID=$(curl -s $BASE/a | head -c 3); curl -s $BASE/b/$ID']), '')
})

test('a literal secret in a script is refused and masked in the report', () => {
  const code = {
    nome: 'sign.mjs',
    conteudo: "const secret = 'supersecretvalue123'\nconsole.log(secret)",
  }
  assert.match(check(['node sign.mjs'], { files: [code] }), /segredo literal/)
  const read = {
    nome: 'sign.mjs',
    conteudo: 'const secret = process.env.SEGREDO\nconsole.log(secret)',
  }
  assert.equal(check(['node sign.mjs'], { files: [read] }), '')
  const { file } = build(['node sign.mjs'], { files: [code] })
  assert.doesNotMatch(renderReport(file), /supersecretvalue123/)
  assert.doesNotMatch(
    check(['curl -s "$BASE/a" -H "X-Api-Key: abcdef123456"']),
    /^$/,
    'literal header key',
  )
  assert.notEqual(check(['curl -s "$BASE/a?password=hunter2hunter2"']), '')
})

test('the report explains known terms inside the card', () => {
  const { file } = build(['curl -s $BASE/a'], {
    resumo: 'O cookie não tem HttpOnly e os cabeçalhos CORS são abertos.',
  })
  const html = renderReport(file)
  const card = html.slice(html.indexOf('<section'), html.indexOf('</section>'))
  assert.match(card, /HttpOnly e Secure/)
  assert.match(card, /CORS/)
})

test('provas.sh lists every non-hypothesis step with markers and trimmed output', () => {
  const { file } = build(['curl -s $BASE/a', 'curl -s $BASE/b'], { restauracao: RESET })
  const text = proofScript(file)
  assert.match(text, /echo "== F1 passo 1"/)
  assert.match(text, /echo "== F1 passo 2"/)
  assert.match(text, /head -c 400/)
  assert.match(text, /DELETE/)
})

test('the first-try examples taught by the skill pass the validator', () => {
  const mission = baseMission({ intensidade: 'ativo', permite_ativo: true, rajada_max: 5 })
  const prep = {
    variaveis: [
      {
        nome: 'TOKEN_A',
        descricao: 't',
        bash: 'TOKEN_A=$(curl -s $BASE/login | head -c 20)',
        powershell: '$TOKEN_A = 1',
      },
      {
        nome: 'ID',
        descricao: 'i',
        bash: 'ID=$(curl -s $BASE/ids | head -c 4)',
        powershell: '$ID = 1',
      },
    ],
  }
  const files = [
    {
      nome: 'p.json',
      conteudo:
        '{"method":"GET","url":"$BASE/api/saldo","n":5,"campos":["saldo"],"variaveis":["TOKEN_A"]}',
    },
    {
      nome: 'r.json',
      conteudo: JSON.stringify({
        inicio: "$BASE/busca?q=%3Cscript%3Ealert('qa-xss-1')%3C/script%3E",
        passos: [],
        variaveis: [],
      }),
    },
    {
      nome: 'token.mjs',
      conteudo:
        "import { createHmac } from 'node:crypto'\nconsole.log(createHmac('sha256', process.env.SEGREDO ?? '').update(process.argv[2] ?? '').digest('hex'))",
    },
  ]
  const steps = [
    'curl -s -H "Authorization: Bearer $TOKEN_A" $BASE/api/pedidos/$ID',
    `curl -s -X POST $BASE/api/itens -H "Authorization: Bearer $TOKEN_A" -H 'Content-Type: application/json' -d '{"nome":"qa"}'`,
    'qa seguranca rajada --missao m.json --pedido p.json',
    'qa seguranca navegador --missao m.json --roteiro r.json',
    'SEGREDO=$(grep -o "chave=[^;]*" "$FONTES/config.js" | cut -d= -f2); TOKEN=$(node token.mjs $ID)',
  ]
  const restauracao = 'curl -s -X DELETE $BASE/api/itens/$ID -H "Authorization: Bearer $TOKEN_A"'
  const input = {
    preparacao: prep,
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
          passos: steps.map((comando) => ({ comando, esperado: 'x' })),
          corrigido: 'y',
          restauracao,
          arquivos: files,
        },
      },
    ],
  }
  const context = { mission, executions: [], candidateCount: 0, now: NOW, sources: ['/src/app'] }
  const parsed = parseFindings(fillFindings(input, context))
  assert.deepEqual(pocProblems(parsed, mission), [])
})

test('the portable burst script defaults to the mission cap and builds requests first', () => {
  const script = portableBurstScript('{"url":"$BASE/x","variaveis":["T"]}', {
    cap: 3,
    mutating: false,
  })
  assert.match(script ?? '', /const count = 3/)
  assert.match(script ?? '', /const prepared = Array\.from/)
})
