import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { proofScript } from '../../src/modules/security/report/proofs.js'
import { baseMission } from '../support/security-fixtures.js'
import { buildProof, proofErrors, runWithSources } from '../support/security-proofs.js'

function listen(server: Server): Promise<number> {
  return new Promise((resolve) =>
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      resolve(typeof address === 'object' && address ? address.port : 0)
    }),
  )
}

const SCRIPT = `import http from 'node:http'
const out = []
const BASE = process.env.BASE
const note = async (label, run) => {
  try {
    out.push(label + ':' + (await run()))
  } catch (error) {
    out.push(label + ':ERRO ' + error.message)
  }
}
await note('dentro', async () => (await fetch(BASE + '/ok')).status)
await note('redireciona', async () => (await fetch(BASE + '/go')).status)
await note('fora', async () => (await fetch('http://127.0.0.1:' + process.env.PB + '/x')).status)
await note('opcoes', async () => {
  http.get(BASE + '/ok', { port: Number(process.env.PB) })
  return 'enviou'
})
for (let i = 0; i < 12; i++) await note('r' + i, async () => (await fetch(BASE + '/ok')).status)
console.log(out.join('\\n'))
`

test('node scripts run behind qa-guard: scope, no redirects and a request cap at run time', async (t) => {
  let outside = 0
  const far = createServer((_request, response) => {
    outside++
    response.end('fora')
  })
  const farPort = await listen(far)
  const near = createServer((request, response) => {
    if (request.url === '/go') {
      response.statusCode = 302
      response.setHeader('location', `http://127.0.0.1:${farPort}/stolen`)
    }
    response.end('ok')
  })
  const nearPort = await listen(near)
  t.after(() => {
    far.close()
    near.close()
  })
  const mission = baseMission({ urls: [`http://127.0.0.1:${nearPort}`] })
  const { file } = buildProof(['node s.mjs'], {
    mission,
    files: [{ nome: 's.mjs', conteudo: SCRIPT }],
    preparacao: { variaveis: [{ nome: 'PB', descricao: 'porta', bash: `PB=${farPort}` }] },
  })
  const script = proofScript(file, mission, '.')
  assert.match(script, /node --import \.\/qa-guard\.mjs s\.mjs/)
  const dir = mkdtempSync(join(tmpdir(), 'qa-guard-'))
  writeFileSync(join(dir, 'provas.sh'), script)
  const child = spawn('bash', ['provas.sh'], { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] })
  let output = ''
  child.stdout.on('data', (chunk: Buffer) => (output += chunk))
  child.stderr.on('data', (chunk: Buffer) => (output += chunk))
  await new Promise((resolve) => child.on('close', resolve))
  assert.match(output, /dentro:200/)
  assert.match(output, /redireciona:302/)
  assert.match(output, /fora:ERRO qa-guard: URL fora do escopo/)
  assert.match(output, /ERRO qa-guard: mais de 10 requisições/)
  assert.match(output, /opcoes:ERRO qa-guard: URL fora do escopo/)
  assert.equal(outside, 0)
})

test('network-capable tools and script shapes outside the scope are refused', () => {
  const script = (conteudo: string, nome = 's.mjs') => ({ nome, conteudo })
  const refused: [string[], { nome: string; conteudo: string }[]][] = [
    [['openssl s_client -connect 127.0.0.1:5432'], []],
    [['sftp host'], []],
    [['node s.mjs http://evil.example/x'], [script('1')]],
    [['node s.mjs'], [script("new WebSocket('ws://evil.example/')")]],
    [['node s.mjs'], [script("const net = await import('node:net')")]],
    [['python3 p.py'], [script('import requests', 'p.py')]],
    [['python3 p.py'], [script('from urllib.request import urlopen', 'p.py')]],
  ]
  for (const [steps, files] of refused)
    assert.notEqual(proofErrors(steps, { files }), '', steps.join(' ; '))
  assert.equal(proofErrors(['python3 p.py'], { files: [script('print(1 + 1)', 'p.py')] }), '')
})

test('cd is refused in the preparation, and lists never expand silently', () => {
  const prep = { variaveis: [{ nome: 'L', descricao: 'x', bash: 'cd "$FONTES"; L=1' }] }
  assert.notEqual(proofErrors(['echo $L'], { preparacao: prep }), '')
  for (const command of [
    'for i in {1..5}; do echo $i; done',
    'X="1 2 3"; for i in $X; do echo $i; done',
    'for i in $(seq 1 20); do for j in $(seq 1 20); do echo $i; done; done',
  ])
    assert.notEqual(proofErrors([command]), '', command)
})

test('write corners after cd into the sources are refused', () => {
  for (const tail of [
    'curl -s $BASE/a -oarq',
    'curl -s $BASE/a --output=arq',
    'curl -s $BASE/a --cookie-jar=arq',
    "sed --expression='w x' a.txt",
    'xxd -r -p a.txt b.txt',
  ])
    assert.notEqual(proofErrors([`cd "$FONTES" && ${tail}`]), '', tail)
})

test('provas.sh masks more secret names, URL passwords and leaves ordinary words alone', () => {
  const secrets = [
    'session_id=valorsecreto1abc',
    'pass=valorsecreto2abc',
    'access_key=valorsecreto3abc',
    'sid=valorsecreto4abc',
    'DATABASE_URL=postgres://usuario:valorsecreto5abc@host/db',
    'private key: valorsecreto6abc',
  ]
  const { output } = runWithSources(
    [...secrets, 'bypass=abcdefghij1'].map((line) => `echo "${line}"`),
  )
  assert.doesNotMatch(output, /valorsecreto/)
  assert.match(output, /bypass=abcdefghij1/)
})

test('ws literals in scope are allowed in scripts; QA_ names are reserved', () => {
  const inScope = { nome: 's.mjs', conteudo: "new WebSocket('ws://127.0.0.1:8088/chat')" }
  assert.equal(proofErrors(['node s.mjs'], { files: [inScope] }), '')
  const out = { nome: 's.mjs', conteudo: "new WebSocket('ws://evil.example/chat')" }
  assert.notEqual(proofErrors(['node s.mjs'], { files: [out] }), '')
  const prep = { variaveis: [{ nome: 'QA_RUN', descricao: 'x', bash: 'QA_RUN=/tmp' }] }
  assert.notEqual(proofErrors(['echo 1'], { preparacao: prep }), '')
})

test('a default expansion cannot name the request target; code-like data files are refused', () => {
  assert.notEqual(proofErrors(['curl -s "${U:-//evil.example}/x"']), '')
  for (const nome of ['a.hta', 'a.wsf', 'a.lnk', 'a.vbs', 'a.ps1', 'a.cmd'])
    assert.notEqual(
      proofErrors(['curl -s $BASE/a'], { files: [{ nome, conteudo: 'x' }] }),
      '',
      nome,
    )
})
