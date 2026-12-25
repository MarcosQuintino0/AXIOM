import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { main } from '../../src/cli.js'
import {
  burstRules,
  parseBurstSpec,
  parseBurstText,
  runBurst,
} from '../../src/modules/security/burst.js'
import { canonicalFindings, pocReport } from '../../src/modules/security/poc.js'
import { termsIn } from '../../src/modules/security/report/glossary.js'
import { resultMarker } from '../../src/modules/security/report/library.js'
import { proofScript } from '../../src/modules/security/report/proofs.js'
import { renderReport } from '../../src/modules/security/report/render.js'
import { canonicalCommand } from '../../src/modules/security/shell-grammar.js'
import { baseMission, expressApp, makeTree } from '../support/security-fixtures.js'
import { buildProof, proofErrors, proofNotes, runWithSources } from '../support/security-proofs.js'

const files = [{ nome: 'a.txt', conteudo: 'x' }]

test('common proof-of-concept shapes are accepted without rewriting by hand', () => {
  const accepted = [
    'for i in $(seq 1 5); do curl -s "$BASE/a/$i"; done',
    'for i in 1 2 3; do curl -s -o /dev/null -w "%{http_code}\\n" "$BASE/a/$i"; done',
    'if curl -s $BASE/a | grep -q ok; then echo sim; elif true; then echo nao; else echo x; fi',
    'cd "$FONTES" && grep -rn x .',
    'N=$((2 + 3 * 4)); echo $N',
    '# comentário\ncurl -s $BASE/a',
    'curl -s \\\n  $BASE/a',
    'grep -c x <<< "abc"',
    'cat <<EOF | head -c 5\nlinha\nEOF',
    "awk -F, '$3 > 1 {print $1}' a.txt",
    'grep -a x a.txt',
    'curl -s -c - -b - -D - $BASE/a',
    'curl -sL $BASE/a',
  ]
  for (const command of accepted) assert.equal(proofErrors([command], { files }), '', command)
})

test('variables assigned in a step stay set for the next steps of that finding', () => {
  const { output } = runWithSources(['T=valor-do-passo-um', 'echo "visto: $T"'])
  assert.match(output, /visto: valor-do-passo-um/)
})

test('redirects are capped automatically and options that change the route are refused', () => {
  assert.match(canonicalCommand('curl -sL $BASE/a').text, /--max-redirs 0/)
  for (const option of [
    '--resolve a.test:80:127.0.0.1',
    '--connect-to a:80:b:80',
    '-x http://127.0.0.1:1',
    '--proxy http://127.0.0.1:1',
    '--unix-socket /tmp/s',
    '-o ../fora.txt',
  ])
    assert.notEqual(proofErrors([`curl -s ${option} $BASE/a`]), '', option)
})

test('a quoted heredoc is data, and the same text expands without the quotes', () => {
  const body = '\n$(curl -s http://evil.example/x)\nEOF'
  assert.equal(proofErrors(["cat <<'EOF'" + body]), '')
  assert.notEqual(proofErrors(['cat <<EOF' + body]), '')
})

test('the hard rules still refuse: scope, destructive actions, literal secrets and unbounded load', () => {
  const script = (conteudo: string) => ({ nome: 'p.mjs', conteudo })
  const refused: [string[], { nome: string; conteudo: string }[]][] = [
    [['curl -s http://evil.example/x'], []],
    [['for i in 1 2; do curl -s http://evil.example/$i; done'], []],
    [['cat <<EOF\n$(curl -s http://evil.example/x)\nEOF'], []],
    [['node p.mjs'], [script("fetch('http://evil.example/x')")]],
    [['node p.mjs'], [script("import { execSync } from 'node:child_process'; execSync('id')")]],
    [['node p.mjs'], [script('while (true) { await fetch(process.env.BASE) }')]],
    [['rm -rf "$FONTES"'], []],
    [['cd "$FONTES" && curl -s $BASE/a -o saida.txt'], []],
    [['cd /etc'], []],
    [['curl -s $BASE/a -H "Authorization: Bearer abcdef1234567890xyz"'], []],
    [['for i in $(seq 1 100000); do curl -s $BASE/a; done'], []],
    [['while true; do curl -s $BASE/a; done'], []],
    [['cat //servidor/pasta/arquivo'], []],
    [['cat file:///etc/hostname'], []],
  ]
  for (const [steps, extra] of refused)
    assert.notEqual(proofErrors(steps, { files: extra }), '', steps.join(' ; '))
  const fine = [script('const r = await fetch(`${process.env.BASE}/a`); console.log(r.status)')]
  assert.equal(proofErrors(['node p.mjs'], { files: fine }), '')
})

test('a mutating proof without a runnable restoration gets ao_final from the mission reset', () => {
  const mission = baseMission({
    intensidade: 'ativo',
    permite_ativo: true,
    comando_reset: 'sh reset-lab.sh',
  })
  const { file } = buildProof(['curl -s -X POST $BASE/a -d x=1'], { mission })
  const report = pocReport(file, mission, [])
  assert.deepEqual(report.errors, [])
  assert.equal(report.fixes.get('F1'), 'ao_final')
  assert.ok(report.warnings.length > 0)
  const bare = baseMission({ intensidade: 'ativo', permite_ativo: true })
  const without = pocReport(
    buildProof(['curl -s -X POST $BASE/a -d x=1'], { mission: bare }).file,
    bare,
    [],
  )
  assert.deepEqual(without.errors, [])
  assert.ok(without.warnings.join(' ').includes('restaura'))
})

test('soft findings are warnings: undefined variables do not block', () => {
  assert.equal(proofErrors(['curl -s $BASE/a/$NAOEXISTE']), '')
  assert.match(proofNotes(['curl -s $BASE/a/$NAOEXISTE']), /NAOEXISTE/)
})

test('a synthetic credential registered in the preparation is not a secret literal', () => {
  const preparacao = {
    variaveis: [
      {
        nome: 'SENHA_LAB',
        descricao: 'senha sintética',
        bash: "export SENHA_LAB='Teste-Prova-9183'",
      },
    ],
  }
  const pedido = {
    nome: 'p.json',
    conteudo: '{"url":"$BASE/login","method":"POST","body":"u=a&p=Teste-Prova-9183","n":2}',
  }
  const command = 'qa seguranca rajada --missao m.json --pedido p.json'
  const mission = baseMission({ rajada_max: 5 })
  const { file } = buildProof([command], { files: [pedido], mission, preparacao })
  const text = pocReport(file, mission, []).errors.join(' ')
  assert.doesNotMatch(text, /segredo/)
})

test('provas.sh masks every secret-looking word and token shape', () => {
  const words = [
    'chave',
    'private_key',
    'pwd',
    'credential',
    'credentials',
    'sessionid',
    'JSESSIONID',
    'PHPSESSID',
    'auth',
    'authorization',
    'db_pass',
    'db_password',
  ]
  const names = ['password', 'passwd', 'api_key', 'apikey', 'token', 'secret', 'senha']
  const headers = ['authorization', 'cookie', 'set-cookie', 'Authorization', 'TOKEN', 'Api_Key']
  const all = [...words, ...names, ...headers]
  const steps = all.flatMap((name, index) => [
    `echo "${name}=valorsecreto${index}abcdef"`,
    `echo "${name}: valorsecreto${index}ghijkl"`,
  ])
  const tokens = [
    'AKIAIOSFODNN7EXAMPLE',
    'ghp_abcdefghijklmnopqrstuvwxyz0123456789',
    'github_pat_abcdefghijklmnopqrstuvwxyz0123',
    'sk_live_abcdefghijklmnop1234',
    'xoxb-1234567890-abcdefghij',
  ]
  const { output } = runWithSources([
    ...steps,
    ...tokens.map((token) => `echo "dado ${token} fim"`),
  ])
  assert.doesNotMatch(output, /valorsecreto/)
  assert.equal((output.match(/\*\*\*\*/g) ?? []).length, steps.length + tokens.length)
  for (const token of tokens) assert.ok(!output.includes(token), token)
  const pem = runWithSources([
    'printf "%s\\n" "-----BEGIN PRIVATE KEY-----" "MIIEvQIBADANBgkq" "-----END PRIVATE KEY-----"',
  ]).output
  assert.doesNotMatch(pem, /MIIEvQ/)
})

test('the marker to look for is masked and capped', () => {
  const marker = resultMarker({
    procure: 'token=abcdef1234567890 ' + 'x'.repeat(300),
    resultado_esperado: 'r',
  })
  assert.ok(marker.length <= 120)
  assert.ok(!marker.includes('abcdef1234567890'))
})

function workspace(t: test.TestContext, mission: Record<string, unknown>) {
  const root = makeTree({ 'src/routes.js': expressApp })
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const file = join(root, 'missao.json')
  writeFileSync(
    file,
    JSON.stringify({
      ...baseMission({
        fontes: [join(root, 'src')],
        evidencias: join(root, 'ev'),
        periodo: { inicio: '2020-01-01T00:00:00Z', fim: '2099-01-01T00:00:00Z' },
      }),
      ...mission,
    }),
  )
  return { root, file }
}

test('varrer always leaves evidencias/varrer-resumo.txt, even when no tool is available', async (t) => {
  const { root, file } = workspace(t, {
    periodo: {
      inicio: new Date(Date.now() - 864e5).toISOString(),
      fim: new Date(Date.now() + 864e5 * 30).toISOString(),
    },
  })
  await main(root, ['seguranca', 'varrer', '--missao', file, '--ferramentas', 'semgrep']).catch(
    () => undefined,
  )
  const summary = join(root, 'ev', 'varrer-resumo.txt')
  assert.ok(existsSync(summary))
  assert.ok(readFileSync(summary, 'utf8').trim().length > 0)
})

test('a rajada step yields the portable script in the HTML and in provas.sh, and it runs', async (t) => {
  let hits = 0
  const server = createServer((_request, response) => {
    hits++
    response.end('{"ok":true}')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const address = server.address()
  const port = typeof address === 'object' && address ? address.port : 0
  const mission = baseMission({ rajada_max: 5, urls: [`http://127.0.0.1:${port}`] })
  const pedido = { nome: 'p-race.json', conteudo: '{"method":"GET","url":"$BASE/x","n":3}' }
  const { file } = buildProof(['qa seguranca rajada --missao missao.json --pedido p-race.json'], {
    mission,
    files: [pedido],
  })
  const html = renderReport(file, burstRules(mission))
  const script = proofScript(file, mission, '.')
  assert.ok(html.includes('node rajada-F1.mjs'))
  assert.ok(script.includes('node rajada-F1.mjs'))
  assert.doesNotMatch(script, /passo manual: rode a rajada/)
  const dir = mkdtempSync(join(tmpdir(), 'qa-v12-'))
  writeFileSync(join(dir, 'provas.sh'), script)
  const child = spawn('bash', ['provas.sh'], { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] })
  const code = await new Promise((resolve) => child.on('close', resolve))
  assert.equal(code, 0)
  assert.equal(hits, 3)
})

test('arithmetic may contain command substitution and stays idempotent', () => {
  const first = canonicalCommand('T=$(( $(date +%s) - 60 )); echo $T')
  assert.deepEqual(first.problems, [])
  assert.equal(canonicalCommand(first.text).text, first.text)
  assert.equal(proofErrors(['T=$(( $(date +%s) - 60 ))', 'echo $T']), '')
  assert.notEqual(proofErrors(['T=$(( $(curl -s http://evil.example/x) + 1 ))']), '')
})

test('values inside a data file are payload, not request targets', () => {
  const data = { nome: 'd.json', conteudo: '{"url":"http://lab-interno:9000/admin"}' }
  const mission = baseMission({ intensidade: 'ativo', permite_ativo: true })
  const options = { mission, files: [data], restauracao: 'ao_final' }
  assert.equal(proofErrors(['curl -s -X POST $BASE/hook -d @d.json'], options), '')
  const request = { nome: 'p.json', conteudo: '{"method":"GET","url":"http://evil.example/x"}' }
  const run = 'qa seguranca rajada --missao m.json --pedido p.json'
  assert.notEqual(proofErrors([run], { ...options, files: [request] }), '')
})

test('the reset prints one status line, in provas.sh and in the card', () => {
  const mission = baseMission({
    intensidade: 'ativo',
    permite_ativo: true,
    comando_reset: 'echo muito; echo barulho',
  })
  const { file } = buildProof(['curl -s -X POST $BASE/a -d x=1'], {
    mission,
    restauracao: 'ao_final',
  })
  const script = proofScript(file, mission, '.')
  assert.match(script, /qa_reset > "\$QA_TMP\/reset\.log" 2>&1/)
  assert.match(script, /laboratório reiniciado \(ok\)/)
  const html = renderReport(file, burstRules(mission))
  assert.match(html, /reset\.log 2&gt;&amp;1|reset\.log 2>&1/)
  const dir = mkdtempSync(join(tmpdir(), 'qa-v12r-'))
  writeFileSync(join(dir, 'provas.sh'), script)
  const run = spawnSync('bash', ['provas.sh'], { cwd: dir, encoding: 'utf8', input: '' })
  assert.doesNotMatch(run.stdout, /barulho/)
  assert.match(run.stdout, /laboratório reiniciado \(ok\)/)
})

test('masking never touches variable expansions, in steps and restorations', () => {
  const mission = baseMission({
    intensidade: 'ativo',
    permite_ativo: true,
    comando_reset: 'echo reset',
  })
  const restauracao = [
    'curl -s -X DELETE $BASE/a -H "Cookie: bsession=${CK_X}"',
    'curl -s -X DELETE $BASE/b -H "Authorization: Bearer $TOKEN"',
    'curl -s -X DELETE "$BASE/c?chave=$K"',
  ].join('\n')
  const { file } = buildProof(
    [
      'curl -s $BASE/a -H "Cookie: bsession=${CK_X}"',
      'curl -s $BASE/b -H "Authorization: Bearer $TOKEN"',
      'curl -s "$BASE/c?chave=$K"',
    ],
    {
      mission,
      restauracao,
      preparacao: {
        variaveis: ['CK_X', 'TOKEN', 'K'].map((nome) => ({
          nome,
          descricao: 'valor sintético',
          bash: `${nome}=$(echo valor-${nome})`,
        })),
      },
    },
  )
  const html = renderReport(file, burstRules(mission))
  const script = proofScript(file, mission, '.')
  for (const text of [html, script]) {
    assert.doesNotMatch(text, /\$…\*\*\*\*|\{…\*\*\*\*/)
    assert.ok(text.includes('${CK_X}') || text.includes('$CK_X'))
    assert.match(text, /Bearer \$\{?TOKEN\}?/)
    assert.match(text, /chave=\$\{?K\}?/)
  }
})

test('a synthetic password the proof registers stays verbatim in a declared data file', () => {
  const mission = baseMission({ intensidade: 'ativo', permite_ativo: true })
  const data = {
    nome: 'convite-aceite.json',
    conteudo: '{"email":"qa@x.test","password":"Qa-Teste-123!"}',
  }
  const { file } = buildProof(['curl -s -X POST $BASE/login -d @convite-aceite.json'], {
    mission,
    restauracao: 'ao_final',
    files: [data],
    preparacao: {
      variaveis: [
        {
          nome: 'CONTA',
          descricao: 'conta de teste',
          bash: `CONTA=$(curl -s -X POST $BASE/register -d '{"email":"qa@x.test","password":"Qa-Teste-123!"}')`,
        },
      ],
    },
  })
  const html = renderReport(file, burstRules(mission))
  const script = proofScript(file, mission, '.')
  assert.ok(html.includes('Qa-Teste-123!') || html.includes('Qa-Teste-123!'.replace('!', '&#33;')))
  assert.ok(script.includes('Qa-Teste-123!'))
  assert.doesNotMatch(html, /Qa…\*\*\*\*/)
})

const NUMERIC_PEDIDO = `{"method":"POST","url":"$BASE/api/appointments","headers":{"Content-Type":"application/json","Cookie":"bsession=$CK_JOAO"},"body":{"slot_id":$SLOT,"note":"a \\"b\\" $CK_JOAO"},"n":4,"campos":["id"],"variaveis":["CK_JOAO","SLOT"]}`

test('a pedido with an unquoted variable in a number position works in the script and the CLI', async (t) => {
  const seen: { cookie: string; body: unknown }[] = []
  const server = createServer((request, response) => {
    let data = ''
    request.on('data', (chunk) => (data += chunk))
    request.on('end', () => {
      seen.push({ cookie: String(request.headers.cookie), body: JSON.parse(data) as unknown })
      response.end('{"id":1}')
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const address = server.address()
  const port = typeof address === 'object' && address ? address.port : 0
  const mission = baseMission({
    intensidade: 'ativo',
    permite_ativo: true,
    rajada_max: 5,
    urls: [`http://127.0.0.1:${port}`],
  })
  const preparacao = {
    variaveis: [
      { nome: 'CK_JOAO', descricao: 'cookie sintético', bash: 'CK_JOAO=sessao-teste-1' },
      { nome: 'SLOT', descricao: 'id numérico', bash: 'SLOT=42' },
    ],
  }
  const { file } = buildProof(['qa seguranca rajada --missao missao.json --pedido p.json'], {
    mission,
    restauracao: 'ao_final',
    files: [{ nome: 'p.json', conteudo: NUMERIC_PEDIDO }],
    preparacao,
  })
  assert.ok(renderReport(file, burstRules(mission)).includes('node rajada-F1.mjs'))
  const script = proofScript(file, mission, '.')
  assert.ok(script.includes('node rajada-F1.mjs'))
  const dir = mkdtempSync(join(tmpdir(), 'qa-v12n-'))
  writeFileSync(join(dir, 'provas.sh'), script)
  const child = spawn('bash', ['provas.sh'], { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] })
  await new Promise((resolve) => child.on('close', resolve))
  assert.equal(seen.length, 4)
  assert.deepEqual(seen[0]?.body, { slot_id: 42, note: 'a "b" sessao-teste-1' })
  assert.equal(seen[0]?.cookie, 'bsession=sessao-teste-1')
  const spec = parseBurstSpec(parseBurstText(NUMERIC_PEDIDO))
  assert.match(spec.body ?? '', /"slot_id":\$SLOT/)
  seen.length = 0
  await runBurst(spec, mission, {
    env: { BASE: mission.urls[0], CK_JOAO: 'sessao-teste-1', SLOT: '42' },
  })
  assert.equal(seen.length, 4)
  assert.deepEqual(seen[0]?.body, { slot_id: 42, note: 'a "b" sessao-teste-1' })
})

test('a pedido that is really invalid JSON is an error, not a silent manual step', () => {
  const broken = { nome: 'p.json', conteudo: '{"method":"GET","url":"$BASE/a","n":2,}' }
  const text = proofErrors(['qa seguranca rajada --missao m.json --pedido p.json'], {
    files: [broken],
  })
  assert.match(text, /não é JSON válido/)
})

test('read-only expansions, data files of any extension and step-defined pedido variables pass', () => {
  for (const command of [
    'echo "${HOME_X:-padrao}" "${#BASE}" "${BASE:0:4}"',
    'curl -s "$BASE/a/${ID:-1}"',
  ])
    assert.equal(proofErrors([command]), '', command)
  const first = canonicalCommand('echo "${BASE:0:4}" ${#BASE}')
  assert.equal(canonicalCommand(first.text).text, first.text)
  assert.notEqual(proofErrors(['curl -s ${BASE:0:20}/x']), '')
  for (const nome of ['a.svg', 'a.xml', 'a.html', 'a.yaml'])
    assert.equal(
      proofErrors(['curl -s $BASE/a'], { files: [{ nome, conteudo: '<x/>' }] }),
      '',
      nome,
    )
  for (const nome of ['a.sh', 'a.exe', 'a.bat'])
    assert.notEqual(
      proofErrors(['curl -s $BASE/a'], { files: [{ nome, conteudo: 'x' }] }),
      '',
      nome,
    )
  const mission = baseMission({ intensidade: 'ativo', permite_ativo: true, rajada_max: 5 })
  const pedido = {
    nome: 'p.json',
    conteudo: '{"method":"GET","url":"$BASE/a/$NOVO","n":2,"variaveis":["NOVO"]}',
  }
  const steps = ['NOVO=$(echo 7)', 'qa seguranca rajada --missao m.json --pedido p.json']
  assert.equal(proofErrors(steps, { mission, files: [pedido] }), '')
  const { file } = buildProof(steps, { mission, files: [pedido] })
  assert.match(proofScript(file, mission, '.'), /\nexport NOVO\n/)
})

test('the glossary explains Redis, cache, X-Forwarded-For and nginx alias; unlisted terms warn', () => {
  const text =
    'Redis sem senha; cache envenenado; confia em X-Forwarded-For; alias do nginx; ' +
    'JWT HS256 RS256 JWKS em /.well-known; confusão de algoritmo; prototype pollution via defaultsDeep'
  const names = termsIn(text).map((term) => term.name)
  const jwt = ['HS256', 'JWKS', 'Confusão de algoritmo', 'Poluição de protótipo']
  for (const part of ['Redis', 'Cache', 'X-Forwarded-For', 'nginx', ...jwt])
    assert.ok(
      names.some((name) => name.includes(part)),
      part,
    )
  assert.match(proofNotes(['curl -s $BASE/a'], { titulo: 'Fila no Kafka exposta' }), /kafka/)
})

test('a variable assigned by a step and read by a pedido is exported in the card and the script', () => {
  const mission = baseMission({
    intensidade: 'ativo',
    permite_ativo: true,
    rajada_max: 5,
    urls: ['http://127.0.0.1:9'],
  })
  const pedido =
    '{"method":"GET","url":"$BASE/a","headers":{"Cookie":"s=$SID"},"n":2,"variaveis":["SID"]}'
  const built = buildProof(
    ['SID=$(curl -s $BASE/login)', 'qa seguranca rajada --missao missao.json --pedido p.json'],
    { mission, restauracao: 'ao_final', files: [{ nome: 'p.json', conteudo: pedido }] },
  )
  const file = canonicalFindings(built.file, mission)
  const html = renderReport(file, burstRules(mission))
  assert.match(html, /export SID=/)
  assert.match(proofScript(file, mission, '.'), /export SID=/)
})

test('a proof whose restoration is the lab reset runs and is shown after the others', () => {
  const mission = baseMission({ comando_reset: 'docker compose down -v' })
  const first = buildProof(['curl -s $BASE/a'], {
    mission,
    id: 'F1',
    severidade: 'alta',
    restauracao: 'docker compose down -v',
  })
  const second = buildProof(['curl -s $BASE/b'], { mission, id: 'F2', restauracao: 'ao_final' })
  const file = { ...first.file, achados: [...first.file.achados, ...second.file.achados] }
  const script = proofScript(file, mission, '.')
  assert.ok(script.indexOf('F2 passo 1') < script.indexOf('F1 passo 1'))
  const html = renderReport(file, burstRules(mission))
  assert.ok(html.indexOf('id="f-F2"') < html.indexOf('id="f-F1"'))
})
