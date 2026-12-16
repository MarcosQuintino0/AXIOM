import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

import { completeFindings } from '../../src/modules/security/findings.js'
import { runTriage } from '../../src/modules/security/pipeline.js'
import { guardScript } from '../../src/modules/security/report/guard-script.js'
import { baseMission, makeTree, NOW } from '../support/security-fixtures.js'

function loaded(root: string, sources: string[]) {
  return {
    mission: baseMission({ urls: ['http://127.0.0.1:8088'] }),
    file: join(root, 'm.json'),
    sources,
    dir: join(root, 'ev'),
    cwd: root,
  }
}

test('runTriage handles a missing tools folder, unknown files and invalid manifests', () => {
  const root = makeTree({
    'src/package.json': '{broken',
    'src/sub/package.json': JSON.stringify({
      dependencies: { prod: '1' },
      devDependencies: { prod: '1', onlydev: '1' },
    }),
  })
  const empty = runTriage(loaded(root, [join(root, 'src')]))
  assert.equal(empty.file.candidatos.length, 0)
  const toolsDir = join(root, 'ev', 'ferramentas')
  mkdirSync(toolsDir, { recursive: true })
  writeFileSync(join(toolsDir, 'notes.txt'), 'ignored')
  writeFileSync(
    join(toolsDir, 'nmap.xml'),
    '<port protocol="tcp" portid="8088"><state state="open"/><service name="http"/></port>',
  )
  const result = runTriage(loaded(root, [join(root, 'src')]))
  assert.equal(result.file.candidatos.length, 1)
  assert.match(result.file.candidatos[0]?.titulo ?? '', /Serviços de rede/)
})

test('completeFindings reads tool runs and candidates when they exist', () => {
  const root = makeTree({ 'src/a.js': 'x' })
  const mission = loaded(root, [join(root, 'src')])
  const input = {
    achados: [
      {
        id: 'F1',
        titulo: 't',
        severidade: 'baixa',
        confianca: 'hipotese',
        cwe: [],
        resumo: 'a',
        impacto: 'b',
        evidencia: 'c',
        poc: { passos: [{ comando: 'curl -s $BASE/', esperado: 'x' }], corrigido: 'y' },
      },
    ],
  }
  assert.equal(completeFindings(mission, input, NOW).achados.length, 1)
  mkdirSync(mission.dir, { recursive: true })
  writeFileSync(join(mission.dir, 'execucoes.json'), '[]')
  writeFileSync(join(mission.dir, 'candidatos.json'), '{"candidatos":[{"x":1},{"x":2}]}')
  assert.equal(completeFindings(mission, input, NOW).achados.length, 1)
  writeFileSync(join(mission.dir, 'candidatos.json'), '[]')
  assert.equal(completeFindings(mission, input, NOW).achados.length, 1)
})

test('the guard script writes the scope and a request cap that never drops below ten', () => {
  const written = (rules: Parameters<typeof guardScript>[0]) => {
    const match = /const scope = (\{.*\})\n/.exec(guardScript(rules))
    return JSON.parse(match?.[1] ?? '{}') as { urls: string[]; exclusoes: string[]; cap: number }
  }
  assert.deepEqual(written({ cap: 0, mutating: false }), { urls: [], exclusoes: [], cap: 1 })
  assert.equal(written({ cap: 3, mutating: false }).cap, 10)
  const wide = written({
    cap: 50,
    mutating: true,
    scope: { urls: ['http://127.0.0.1:9'], exclusoes: ['/logout'] },
  })
  assert.deepEqual(wide, { urls: ['http://127.0.0.1:9'], exclusoes: ['/logout'], cap: 50 })
})
