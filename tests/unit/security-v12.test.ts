import assert from 'node:assert/strict'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

import { main } from '../../src/cli.js'
import { pocReport } from '../../src/modules/security/poc.js'
import { resultMarker } from '../../src/modules/security/report/library.js'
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

test('compound commands and here-documents are re-serialized and stay idempotent', () => {
  const commands = [
    'for i in $(seq 1 3); do echo $i; done',
    'if true; then echo a; else echo b; fi',
    'x=$((1+2)); echo $x',
    'grep -c a <<< "a b"',
    'cat <<EOF\numa linha $BASE\nEOF',
    "cat <<'EOF'\nsem $expansao\nEOF",
    '# nota\necho ok',
  ]
  for (const command of commands) {
    const first = canonicalCommand(command)
    assert.deepEqual(first.problems, [], command)
    const second = canonicalCommand(first.text)
    assert.deepEqual(second.problems, [], first.text)
    assert.equal(second.text, first.text, command)
  }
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
  const steps = words.map((name, index) => `echo "${name}=valorsecreto${index}abcdef"`)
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
