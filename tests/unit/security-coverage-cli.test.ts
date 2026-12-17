import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

import { cli } from '../../src/cli.js'
import { baseMission, makeTree } from '../support/security-fixtures.js'

test('the cli exits with a failure code when the security validation lists problems', async (t) => {
  const root = makeTree({ 'src/a.js': 'x' })
  const mission = baseMission({
    fontes: [join(root, 'src')],
    evidencias: join(root, 'ev'),
    periodo: {
      inicio: new Date(Date.now() - 864e5).toISOString(),
      fim: new Date(Date.now() + 864e5 * 30).toISOString(),
    },
  })
  writeFileSync(join(root, 'missao.json'), JSON.stringify(mission))
  const findings = {
    achados: [
      {
        id: 'F1',
        titulo: 'Teste',
        severidade: 'baixa',
        confianca: 'hipotese',
        cwe: [],
        resumo: 'a',
        impacto: 'b',
        evidencia: 'c',
        poc: {
          passos: [{ comando: 'curl http://evil.example/', esperado: 'ok' }],
          corrigido: 'nada',
        },
      },
    ],
  }
  writeFileSync(join(root, 'ruim.json'), JSON.stringify(findings))
  const logged: string[] = []
  const original = console.log
  const previous = process.exitCode
  console.log = (...items: unknown[]) => void logged.push(items.join(' '))
  t.after(() => {
    console.log = original
    process.exitCode = previous
  })
  await cli(root, [
    'seguranca',
    'relatorio',
    '--missao',
    join(root, 'missao.json'),
    '--achados',
    join(root, 'ruim.json'),
    '--so-validar',
  ])
  assert.match(logged.join('\n'), /problema\(s\):/)
  assert.equal(process.exitCode, 1)
})
