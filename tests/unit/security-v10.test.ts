import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHmac, generateKeyPairSync } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { burstRules } from '../../src/modules/security/burst.js'
import { maskSecrets } from '../../src/modules/security/mask.js'
import { pocProblems } from '../../src/modules/security/poc.js'
import { burstFileName } from '../../src/modules/security/report/burst-script.js'
import { CALC_SCRIPT } from '../../src/modules/security/report/calc-script.js'
import { termsIn } from '../../src/modules/security/report/glossary.js'
import { proofScript } from '../../src/modules/security/report/proofs.js'
import { renderReport } from '../../src/modules/security/report/render.js'
import { canonicalCommand } from '../../src/modules/security/shell-grammar.js'
import { baseMission } from '../support/security-fixtures.js'
import {
  buildProof,
  proofErrors,
  proofProblems,
  reportNotes,
  runWithSources,
} from '../support/security-proofs.js'

const canonical = (command: string) => canonicalCommand(command)

test('the canonical form is a fixed point: re-parsing it changes nothing', () => {
  const corpus = [
    `curl -s "$BASE/search?q=' OR 1=1--"`,
    `curl -s $BASE/search --data-urlencode "q=' OR 1=1--"`,
    `grep -o "'id'" a.txt`,
    `echo "it's" | grep -o "t's"`,
    `echo 'a"b' "c'd" '$x' "\\$y"`,
    `echo "a'b$HOME'c"`,
    `printf '%s' "''"`,
    `echo "'"`,
    `echo ''`,
    `echo "$(echo "it's")"`,
    `echo $(grep -o "'x'" a.txt) | cut -d"'" -f2`,
    `echo !x "a!b" 'a!b'`,
    `curl -s -H "X-Q: it's" $BASE/a`,
  ]
  for (const command of corpus) {
    const first = canonical(command)
    assert.deepEqual(first.problems, [], command)
    const second = canonical(first.text)
    assert.deepEqual(second.problems, [], `${command} -> ${first.text}`)
    assert.equal(second.text, first.text, command)
  }
})

test('the canonical form is a fixed point over seeded random words', () => {
  const pieces = ["'", '"', '$', '`', '\\', ' ', 'a', 'B', '1', '=', '-', '!', '$BASE', '${BASE}']
  let state = 7
  const next = () => {
    state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff
    return state
  }
  let checked = 0
  for (let round = 0; round < 400; round++) {
    const body = Array.from(
      { length: 1 + (next() % 6) },
      () => pieces[next() % pieces.length],
    ).join('')
    const quote = next() % 2 === 0 ? '"' : "'"
    const command = `echo ${quote}${body}${quote} x`
    const first = canonical(command)
    if (first.problems.length) continue
    checked++
    const second = canonical(first.text)
    assert.deepEqual(second.problems, [], `${command} -> ${first.text}`)
    assert.equal(second.text, first.text, command)
  }
  assert.ok(checked > 40, `only ${checked} words parsed`)
})

test('cd goes to the sources or a subfolder; exit and paths outside are refused', () => {
  for (const command of ['cd /etc', 'cd ..', 'exit 0'])
    assert.notEqual(proofErrors([command]), '', command)
  assert.equal(proofErrors(['cd "$FONTES" && grep -rn x .']), '')
  assert.equal(proofErrors(['cd "$FONTES"', 'grep -n x app/a.py']), '')
  assert.notEqual(proofErrors(['cd "$FONTES" && curl -s $BASE/a -o saida.txt']), '')
  assert.equal(proofErrors(['grep -n x "$FONTES/app/a.py"']), '')
})

test('text tools refuse only the options that write or execute', () => {
  const files = [{ nome: 'a.txt', conteudo: 'x' }]
  const good = [
    'grep -f a.txt b.txt',
    'grep -a -q -s -H -x -P "a+" a.txt',
    'grep --include=x -r y a.txt',
    'head -n 3 a.txt',
    'head -5 a.txt',
    'sort -V -f a.txt',
    'sort -t, -k2 a.txt',
    'cut -s -d, -f1 a.txt',
    'wc -l --files0-from=a.txt',
    'sed -n 5p a.txt',
    'sed -e "s/a/b/" -e 2p a.txt',
    "awk '$3 > 100' a.txt",
    "awk -F, '{print $2}' a.txt",
    "awk '$3 > 100 || $1 == 2 {print $1}' a.txt",
    'base64 -d a.txt',
    'cat a.txt',
    'jq .a a.txt',
  ]
  for (const command of good) assert.equal(proofErrors([command], { files }), '', command)
  const bad = [
    'tail -f a.txt',
    'sort -o out.txt a.txt',
    'sort --output=out.txt a.txt',
    'sort --compress-program=sh a.txt',
    'sed -i s/a/b/ a.txt',
    'sed -n "w out.txt" a.txt',
    'sed "1e id" a.txt',
    'sed -f s.sed a.txt',
    'awk \'{print $1 > "out.txt"}\' a.txt',
    'awk \'{print $1 | "sh"}\' a.txt',
    'awk \'BEGIN{system("id")}\'',
    'awk \'{getline x < "/etc/passwd"}\' a.txt',
    'awk -f prog.awk a.txt',
    'uniq a.txt b.txt',
    'date -s 2020-01-01',
    'printf -v x 1',
    "printf '%0100000d' 1",
    "printf '%*d' 5 1",
    'cat \\\\host\\share\\x',
    'cat file:///etc/hostname',
    'tee out.txt',
  ]
  for (const command of bad) assert.notEqual(proofErrors([command], { files }), '', command)
})

test('sleep is capped per call and per finding', () => {
  assert.equal(proofErrors(['sleep 2', 'sleep 2']), '')
  assert.notEqual(proofErrors(['sleep 11']), '')
  assert.notEqual(proofErrors(Array.from({ length: 5 }, () => 'sleep 8')), '')
})

test('writes go only to a plain file, /dev/null, or - for cookies and headers', () => {
  for (const target of ['&1', 'NUL', '$null', '/etc/x', '../x'])
    assert.notEqual(proofErrors([`curl -s -o ${target} $BASE/a`]), '', target)
  assert.equal(proofErrors(['curl -s -o /dev/null $BASE/a']), '')
  assert.equal(proofErrors(['curl -s -c - -b - -D - $BASE/a']), '')
})

const hasBash = spawnSync('bash', ['-c', 'true']).status === 0

test('provas.sh leaves nothing in FONTES, keeps its folder and removes its temp files', () => {
  if (!hasBash) return
  const { output, sources, dir } = runWithSources([
    'grep -n x "$FONTES/app/a.py"',
    'grep -c y "$FONTES/app/a.py"',
  ])
  assert.match(output, /x = 1/)
  assert.deepEqual(readdirSync(join(sources, 'app')), ['a.py'])
  assert.deepEqual(readdirSync(sources), ['app'])
  assert.ok(!existsSync(join(dir, '.provas.tmp')))
  assert.deepEqual(
    readdirSync(dir).filter((name) => name.startsWith('.')),
    [],
  )
})

test('a step cannot change the directory or variables seen by the next one', () => {
  if (!hasBash) return
  const { output, dir } = runWithSources(['echo marca > novo.txt', 'echo ok | wc -l'])
  assert.match(output, /== /)
  assert.ok(existsSync(join(dir, 'novo.txt')))
  const script = proofScript(
    buildProof(['echo a'], { mission: baseMission() }).file,
    baseMission(),
    '.',
  )
  assert.match(script, /^\($/m)
  assert.match(script, /mktemp -d/)
  assert.match(script, /trap /)
})

test('qa-calc turns a public RSA JWK into a PEM and reads only declared key files', () => {
  const dir = mkdtempSync(join(tmpdir(), 'qa-calc-'))
  writeFileSync(join(dir, 'qa-calc.mjs'), CALC_SCRIPT)
  const pair = generateKeyPairSync('rsa', { modulusLength: 1024 })
  const jwk = pair.publicKey.export({ format: 'jwk' })
  const pemFile = pair.publicKey.export({ type: 'spki', format: 'pem' })
  const run = (args: string[], input = '') =>
    spawnSync('node', ['qa-calc.mjs', ...args], { cwd: dir, input, encoding: 'utf8' })
  const pem = run(['jwk-to-pem'], JSON.stringify(jwk))
  assert.equal(pem.status, 0, pem.stderr)
  assert.match(pem.stdout, /^-----BEGIN PUBLIC KEY-----/)
  assert.equal(pem.stdout, pemFile, 'the PEM is exactly what node exports')
  assert.notEqual(run(['jwk-to-pem'], '{"kty":"RSA","d":"x"}').status, 0)
  for (const bad of ['{"kty":"RSA"}', '{"kty":"RSA","n":1,"e":2}', 'null', '[]']) {
    const failed = run(['jwk-to-pem'], bad)
    assert.equal(failed.status, 2, bad)
    assert.doesNotMatch(failed.stderr, /node:internal|at /)
  }
  const viaShell = pem.stdout.replace(/\n$/, '')
  const signed = run(['hmac-sha256', '--msg', 'a.b', '--chave', viaShell, '--com-quebra-final'])
  assert.equal(signed.stdout.trim(), createHmac('sha256', pemFile).update('a.b').digest('hex'))
  const without = run(['hmac-sha256', '--msg', 'a.b', '--chave', viaShell])
  assert.notEqual(without.stdout, signed.stdout)
  const missing = run(['hmac-sha256', '--msg', 'a', '--chave-arquivo', 'nao-existe.txt'])
  assert.equal(missing.status, 2)
  assert.doesNotMatch(missing.stderr, /at .*node:|Error:/)
  assert.match(missing.stderr, /declare-o em arquivos/)
  const token = run(['jwt-hs256', '--payload', '{"sub":"1"}', '--chave', pem.stdout.trim()])
  assert.match(token.stdout, /^eyJ[\w-]+\.[\w-]+\.[\w-]+/)
  assert.match(
    proofProblems(['node qa-calc.mjs hmac-sha256 --msg a --chave-arquivo outro.txt']),
    /declarado em arquivos/,
  )
  assert.equal(
    proofProblems(['node qa-calc.mjs hmac-sha256 --msg a --chave-arquivo k.txt'], {
      files: [{ nome: 'k.txt', conteudo: 'k' }],
    }),
    '',
  )
})

test('code references must lie inside a source, with no traversal or absolute escape', () => {
  const root = mkdtempSync(join(tmpdir(), 'qa-ref-'))
  const sources = join(root, 'src')
  mkdirSync(sources)
  writeFileSync(join(sources, 'a.py'), 'one\ntwo\n')
  writeFileSync(join(root, 'secret.txt'), 'a\nb\n')
  const { file, mission } = buildProof(['curl -s $BASE/a'])
  const finding = file.achados[0]
  assert.ok(finding)
  const check = (arquivo: string) =>
    reportNotes(
      { ...file, achados: [{ ...finding, componentes: [{ arquivo, linha: 1 }] }] },
      mission,
      [sources],
    )
  assert.equal(check('a.py'), '')
  assert.match(check('../secret.txt'), /não existe/)
  assert.match(check(join(root, 'secret.txt').replaceAll('\\', '/')), /não existe/)
  try {
    symlinkSync(join(root, 'secret.txt'), join(sources, 'link.txt'))
    assert.match(check('link.txt'), /não existe/)
  } catch {
    // symlinks may need privileges on Windows; the checks above already cover the escape
  }
})

test('only absent defensive headers are capped at low; CORS and Host findings keep severity', () => {
  const severity = (titulo: string, cwe: string[]) =>
    buildProof(['curl -sI $BASE/'], { titulo, cwe, severidade: 'alta' }).file.achados[0]?.severidade
  assert.equal(severity('Cabeçalhos de segurança ausentes', ['CWE-693']), 'baixa')
  assert.equal(severity('Falta X-Frame-Options', ['CWE-1021']), 'baixa')
  assert.equal(severity('Cabeçalho CSP ausente', []), 'baixa')
  assert.equal(
    severity('Sem proteção contra clickjacking e sem Content-Security-Policy', [
      'CWE-1021',
      'CWE-693',
    ]),
    'baixa',
  )
  assert.equal(
    severity('CORS com credenciais reflete a origem nos cabeçalhos', ['CWE-942']),
    'alta',
  )
  assert.equal(severity('Injeção por cabeçalho Host', ['CWE-16']), 'alta')
  assert.equal(severity('Cabeçalho CORS permissivo', ['CWE-346']), 'alta')
  assert.equal(severity('Cabeçalhos ausentes e SQL injection', ['CWE-89']), 'alta')
  for (const title of [
    'Bypass do limite de tentativas de login',
    'Proteção CSRF desativada',
    'CORS aberto com credenciais',
    'Ausência de proteção contra força bruta',
    'WAF desativado',
    'Assinatura do webhook ausente',
    'Limitação de taxa no OTP',
  ])
    assert.equal(severity(title, ['CWE-693']), 'alta', title)
  assert.equal(
    severity('Respostas sem cabeçalhos de segurança (CSP, X-Frame-Options, nosniff)', ['CWE-693']),
    'baixa',
  )
})

test('masking never alters $NAME or ${NAME} expansions in commands', () => {
  const command = 'curl -s -H "X-Api-Key: $KEY" "$BASE/a?token=${TOKEN}&senha=$SENHA"'
  assert.equal(maskSecrets(command), command)
  assert.notEqual(maskSecrets('token=abcdef123456'), 'token=abcdef123456')
})

test('printing a secret file or quoting a secret in the expected result is refused', () => {
  assert.match(
    proofProblems(['cat segredo.txt'], { files: [{ nome: 'segredo.txt', conteudo: 'x' }] }),
    /segredo/,
  )
  assert.match(proofProblems(['grep -n x "$FONTES/app/senha.txt"']), /segredo/)
  assert.equal(proofProblems(['grep -rn "process.env" "$FONTES/src"']), '')
})

test('the provas.sh output filter masks every secret-looking name', () => {
  if (!hasBash) return
  const names = ['password', 'passwd', 'api_key', 'apikey', 'token', 'secret', 'senha']
  const more = ['authorization', 'cookie', 'set-cookie', 'Authorization', 'TOKEN', 'Api_Key']
  const steps = [...names, ...more].flatMap((name, index) => [
    `echo "${name}=valorsecreto${index}abcdef"`,
    `echo "${name}: valorsecreto${index}ghijkl"`,
  ])
  const { output } = runWithSources(steps)
  assert.doesNotMatch(output, /valorsecreto/)
  assert.equal((output.match(/\*\*\*\*/g) ?? []).length, steps.length)
})

test('two burst scripts in one finding get distinct file names, equal in HTML and provas.sh', () => {
  const mission = baseMission({ intensidade: 'ativo', permite_ativo: true, rajada_max: 5 })
  const request = JSON.stringify({ method: 'GET', url: '$BASE/a', n: 2 })
  const { file } = buildProof(
    [
      'qa seguranca rajada --missao m.json --pedido p1.json',
      'qa seguranca rajada --missao m.json --pedido p2.json',
    ],
    {
      mission,
      files: [
        { nome: 'p1.json', conteudo: request },
        { nome: 'p2.json', conteudo: request },
      ],
    },
  )
  const html = renderReport(file, burstRules(mission))
  const script = proofScript(file, mission, '.')
  for (const name of ['rajada-F1.mjs', 'rajada-F1.2.mjs']) {
    assert.ok(html.includes(`node ${name}`), `${name} in html`)
    assert.ok(script.includes(`node ${name}`), `${name} in provas.sh`)
  }
  assert.doesNotMatch(html, /simultâneos/)
})

test('the glossary explains JWT algorithms, JWKS, algorithm confusion and prototype pollution', () => {
  const names = termsIn(
    'JWT HS256 RS256 JWKS em /.well-known; confusão de algoritmo; prototype pollution via defaultsDeep',
  ).map((term) => term.name)
  for (const part of ['HS256', 'JWKS', 'Confusão de algoritmo', 'Poluição de protótipo'])
    assert.ok(
      names.some((name) => name.includes(part)),
      part,
    )
})

test('a browser-only finding needs an HTTP proof; the visual step becomes optional', () => {
  const roteiro = { nome: 'r.json', conteudo: '{"inicio":"$BASE/x","passos":[],"variaveis":[]}' }
  const browser = 'qa seguranca navegador --missao m.json --roteiro r.json'
  assert.match(proofProblems([browser], { files: [roteiro] }), /nível HTTP/)
  const { file, mission } = buildProof(['curl -s "$BASE/busca?q=%3Cb%3E"', browser], {
    files: [roteiro],
  })
  assert.deepEqual(pocProblems(file, mission), [])
  const html = renderReport(file, burstRules(mission))
  assert.match(html, /Confirmação visual \(opcional\)/)
  assert.ok(html.indexOf('busca?q=') < html.indexOf('Confirmação visual'))
})

test('the reader sees the reset commands, a first line to start clean and files before commands', () => {
  const mission = baseMission({
    intensidade: 'ativo',
    permite_ativo: true,
    comando_reset: 'docker compose down -v',
  })
  const { file } = buildProof(['curl -s -X POST $BASE/a -d x=1', 'node qa-calc.mjs now-epoch'], {
    mission,
    restauracao: 'ao_final',
    preparacao: {
      variaveis: [{ nome: 'T', descricao: 'd', bash: 'T=$(node qa-calc.mjs now-epoch)' }],
    },
  })
  const html = renderReport(file, burstRules(mission))
  assert.match(
    html,
    /Comece com o laboratório recém-reiniciado: <code>\( docker compose down -v \) &gt; reset\.log/,
  )
  assert.match(html, /um por vez/)
  assert.doesNotMatch(html, /provas\.sh já faz isso/)
  assert.match(html, /reinicie o laboratório:<\/p><pre><code>\( docker compose down -v \)/)
  const section = html.slice(html.indexOf('Antes de começar'))
  assert.ok(section.indexOf('qa-calc.mjs') < section.indexOf('<h3>T</h3>'))
})

test('a long expected result shows a short marker to look for', () => {
  const long = `A resposta traz o campo "${'x'.repeat(10)}" no meio de ${'texto '.repeat(30)}`
  const { file } = buildProof(['curl -s $BASE/a'])
  const step = file.achados[0]?.poc.passos[0]
  assert.ok(step)
  step.resultado_esperado = long
  const html = renderReport(file)
  assert.match(html, /Procure por: <code>x{10}<\/code>/)
  step.procure = 'marcador-curto'
  assert.match(renderReport(file), /Procure por: <code>marcador-curto<\/code>/)
  assert.match(proofScript(file, baseMission(), '.'), /procure por: marcador-curto/)
})

test('burst file names cannot collide between a second burst and a finding id', () => {
  assert.notEqual(burstFileName('F1', 2), burstFileName('F1-2', 1))
})
