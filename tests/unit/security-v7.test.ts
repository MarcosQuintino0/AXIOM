import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { parseFindings } from '../../src/contracts/security.js'
import { hasLiteralSecret } from '../../src/modules/security/mask.js'
import { ensureGlobOff } from '../../src/modules/security/proof-text.js'
import { proofScript } from '../../src/modules/security/report/proofs.js'
import { baseMission } from '../support/security-fixtures.js'
import { buildProof, proofProblems } from '../support/security-proofs.js'

const active = () => baseMission({ intensidade: 'ativo', permite_ativo: true, rajada_max: 5 })
const hasBash = spawnSync('bash', ['-c', 'true']).status === 0

/** Run provas.sh in a fresh folder inside a fresh parent; returns the folder and the parent. */
function runScript(script: string) {
  const parent = mkdtempSync(join(tmpdir(), 'qa-provas-'))
  const dir = join(parent, 'work')
  mkdirSync(dir)
  writeFileSync(join(dir, 'provas.sh'), script)
  const result = spawnSync('bash', [join(dir, 'provas.sh')], { cwd: parent, encoding: 'utf8' })
  return { parent, dir, output: result.stdout + result.stderr }
}

test('ids, variable names and file names that reach a shell are validated', () => {
  for (const id of ['F$(touch x)', 'F`id`', 'F1"; touch y; echo "', 'F\n1'])
    assert.match(proofProblems(['curl -s $BASE/a'], { id }), /id/, id)
  const bad = [
    '../x.txt',
    '/tmp/x',
    'x.txt\ntouch y',
    '.hidden',
    'a..b',
    'sub/x.txt',
    '.curlrc',
    '_curlrc',
  ]
  for (const nome of bad)
    assert.notEqual(
      proofProblems(['curl -s $BASE/a'], { files: [{ nome, conteudo: 'x' }] }),
      '',
      nome,
    )
  const prep = (nome: string) => ({
    variaveis: [{ nome, descricao: 'd', bash: `${nome}=1`, powershell: '$X = 1' }],
  })
  for (const nome of ['T"; touch z; "', 't', 'PATH', 'NODE_OPTIONS', 'http_proxy', 'ALL_PROXY'])
    assert.notEqual(proofProblems(['curl -s $BASE/a'], { preparacao: prep(nome) }), '', nome)
})

test('assignments and exports cannot redirect the tools', () => {
  for (const command of [
    'export http_proxy=http://127.0.0.1:3128',
    'export ALL_PROXY=socks5://127.0.0.1:1',
    'export CURL_HOME=.',
    'export PATH=.:$PATH',
    'NODE_OPTIONS=--import=./q.mjs node p.mjs',
    'http_proxy=http://127.0.0.1:1 curl -s $BASE/a',
    'export BASH_ENV=x',
    'for PATH in a; do curl -s $BASE/a; done',
  ])
    assert.notEqual(
      proofProblems([command], { files: [{ nome: 'p.mjs', conteudo: 'console.log(1)' }] }),
      '',
      command,
    )
  assert.equal(proofProblems(['TOKEN_A=1; export TOKEN_A; curl -s $BASE/a']), '')
})

test('node and python3 only run declared files with the right extension, all scanned', () => {
  const bad = "await fetch(process.env.BASE + '/x')"
  for (const [command, nome] of [
    ['node p.mts', 'p.mts'],
    ['node p.txt', 'p.txt'],
    ['node p', 'p'],
    ['python3 p.txt', 'p.txt'],
    ['python3 p.pyw', 'p.pyw'],
  ] as const)
    assert.notEqual(proofProblems([command], { files: [{ nome, conteudo: bad }] }), '', command)
  assert.notEqual(proofProblems(['node p.mjs'], { files: [{ nome: 'p.mjs', conteudo: bad }] }), '')
  assert.equal(
    proofProblems(['node p.mjs'], { files: [{ nome: 'p.mjs', conteudo: 'console.log(1)' }] }),
    '',
  )
})

test('every restoration line is validated, whether or not the proof changes data', () => {
  assert.match(
    proofProblems(['curl -s $BASE/a'], { restauracao: 'curl -s -X DELETE http://evil.example/x' }),
    /fora do escopo/,
  )
  assert.match(
    proofProblems(['curl -s $BASE/a'], {
      restauracao: 'Nada a desfazer: só leitura\ncurl http://evil.example/x',
    }),
    /fora do escopo/,
  )
  assert.match(
    proofProblems(['curl -s -X DELETE $BASE/a/1'], {
      mission: active(),
      restauracao: 'curl -s $BASE/a/1',
    }),
    /executável/,
  )
  assert.equal(
    proofProblems(['curl -s -X POST $BASE/a -d a=1'], {
      mission: active(),
      restauracao: 'curl -s -X DELETE \\\n  $BASE/a/1',
    }),
    '',
  )
  assert.notEqual(
    proofProblems(["curl -s -X DELETE '$BASE/api/users/1?x=login'"], { mission: active() }),
    '',
  )
  assert.notEqual(
    proofProblems(['curl -s -X POST $BASE/api/tokens/revoke'], { mission: active() }),
    '',
  )
  assert.equal(proofProblems(['curl -s -X POST $BASE/api/login -d a=1'], { mission: active() }), '')
})

test('variables concatenate, secret-looking queries with variables pass, globs need no flag', () => {
  const prep = {
    variaveis: [
      { nome: 'HOSTA', descricao: 'd', bash: 'HOSTA=$(echo x)', powershell: '$HOSTA = 1' },
      { nome: 'SIG', descricao: 'd', bash: 'SIG=$(echo abc)', powershell: '$SIG = 1' },
    ],
  }
  const commands = [
    'curl -s "$BASE$HOSTA"',
    'curl -s "$BASE/x?token=$SIG&sig=${SIG}9"',
    'curl -s "$BASE/a[1-3]/{a,b}"',
    'curl -s "http://[::1]:8088/x"',
  ]
  for (const command of commands)
    assert.equal(
      proofProblems([command], { preparacao: prep }).includes('credencial'),
      false,
      command,
    )
  assert.equal(hasLiteralSecret('curl -s "$BASE/x?token=$SIG"'), false)
  assert.equal(hasLiteralSecret('curl -s "$BASE/x?token=abcdef123456"'), true)
  assert.match(ensureGlobOff('curl -s "$BASE/a[1-3]"'), /curl -g -s/)
  assert.equal(ensureGlobOff('curl -s "${BASE}/a"'), 'curl -s "${BASE}/a"')
})

test('script false refusals are gone and the write and import gaps are closed', () => {
  const ok = [
    [
      'import os\nfrom urllib.parse import quote\nprint(open("local.json").read(), quote("a"))',
      'p.py',
    ],
    [
      "import { createHmac } from 'node:crypto'\nconst token = createHmac('sha256', process.env.S).update('a').digest('hex')",
      'p.mjs',
    ],
    [
      "import process from 'node:process'\n// request to the URL\nconsole.log(process.env.URL, 'spawn')",
      'p.mjs',
    ],
  ] as const
  for (const [conteudo, nome] of ok)
    assert.equal(
      proofProblems([`${nome.endsWith('py') ? 'python3' : 'node'} ${nome}`], {
        files: [{ nome, conteudo }],
      }),
      '',
      nome,
    )
  const bad = [
    ['import json, shutil', 'p.py'],
    ['import json, ctypes', 'p.py'],
    ["require('fs').createWriteStream('x')", 'p.cjs'],
    ["import fs from 'fs'\nfs.truncateSync('x')", 'p.mjs'],
    ["import fs from 'node:fs'\nconsole.log(fs.readFileSync('/etc/passwd'))", 'p.mjs'],
    ['while (true) {}', 'p.js'],
    ["open('x', 'w')", 'p.py'],
  ] as const
  for (const [conteudo, nome] of bad)
    assert.notEqual(
      proofProblems([`${nome.endsWith('py') ? 'python3' : 'node'} ${nome}`], {
        files: [{ nome, conteudo }],
      }),
      '',
      conteudo,
    )
  assert.notEqual(proofProblems(['sort --compress-program=curl a.txt']), '')
})

test(
  'provas.sh built from hostile data runs with no effect outside its folder',
  { skip: !hasBash },
  () => {
    const hostile = [
      "QA_EOF_1\ntouch ../PWNED_HD\n'; touch ../PWNED_Q; '",
      '$(touch ../PWNED_SUB) `touch ../PWNED_BT`',
    ]
    const { file, mission } = buildProof(['echo ok'], {
      titulo: 'T"; touch ../PWNED_T; "',
      files: hostile.map((conteudo, index) => ({ nome: `d${index}.txt`, conteudo })),
    })
    const { parent, dir, output } = runScript(proofScript(file, mission))
    for (const name of ['PWNED_HD', 'PWNED_Q', 'PWNED_SUB', 'PWNED_BT', 'PWNED_T'])
      assert.equal(existsSync(join(parent, name)), false, name)
    hostile.forEach((conteudo, index) =>
      assert.equal(readFileSync(join(dir, `d${index}.txt`), 'utf8'), conteudo),
    )
    assert.match(output, /== F1 passo 1/)
    const raw = JSON.parse(JSON.stringify(file)) as { achados: { id: string }[] }
    const first = raw.achados[0]
    if (first) first.id = 'F$(touch ../PWNED_ID)'
    assert.throws(() => proofScript(parseFindings(raw), mission), /provas\.sh/)
    assert.throws(
      () =>
        proofScript(
          parseFindings({
            ...raw,
            achados: [
              {
                ...first,
                id: 'F1',
                poc: {
                  ...(first as object as { poc: object }).poc,
                  arquivos: [{ nome: '../x', conteudo: 'x' }],
                },
              },
            ],
          }),
          mission,
        ),
      /provas\.sh/,
    )
  },
)

test(
  'provas.sh is self contained and resets the lab then prepares again',
  { skip: !hasBash },
  () => {
    const mission = baseMission({ comando_reset: 'echo R >> reset.log' })
    const prep = {
      variaveis: [
        {
          nome: 'TOKEN_A',
          descricao: 'd',
          bash: 'echo P >> prep.log; TOKEN_A=1',
          powershell: '$X = 1',
        },
      ],
    }
    const { file } = buildProof(
      ['echo ok', 'qa seguranca navegador --missao m.json --roteiro r.json'],
      {
        mission,
        preparacao: prep,
        restauracao: 'echo R >> reset.log',
        files: [
          {
            nome: 'r.json',
            conteudo:
              '{"inicio":"$BASE/x","passos":[{"acao":"click","seletor":"#b"}],"variaveis":[]}',
          },
        ],
      },
    )
    const script = proofScript(file, mission)
    assert.doesNotMatch(script, /\bqa seguranca/)
    assert.match(script, /cd "\$\(dirname "\$0"\)"/)
    const { dir, output } = runScript(script)
    assert.equal(readFileSync(join(dir, 'reset.log'), 'utf8').trim().split('\n').length, 2)
    assert.equal(readFileSync(join(dir, 'prep.log'), 'utf8').trim().split('\n').length, 2)
    assert.match(output, /passo manual: Clique em #b/)
  },
)

test('the discarded hypothesis accepts titulo as an alias of hipotese', () => {
  const { file } = buildProof(['curl -s $BASE/a'])
  const raw = {
    ...JSON.parse(JSON.stringify(file)),
    hipoteses_descartadas: [{ titulo: 'x', motivo: 'y' }],
  }
  assert.equal(parseFindings(raw).hipoteses_descartadas[0]?.hipotese, 'x')
})
