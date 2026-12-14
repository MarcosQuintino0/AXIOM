import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { isRecord } from '../../src/contracts/record.js'
import type { Mission } from '../../src/core/types.js'
import type { Contracts } from './contracts.js'

const mission: Mission = {
  mode: 'explore',
  environment: 'lab',
  authorized: true,
  url: 'http://127.0.0.1:3456',
  prompt: 'Conferir o total da fatura sintética',
  budget: { maxRuns: 2, maxSteps: 8, maxMinutes: 5 },
}
const plan = {
  auto: false,
  risks: [
    { title: 'Total da fatura', reason: 'Conferir arredondamento', priority: 'high', area: 'form' },
  ],
}
const commands = [
  ['--version'],
  ['help'],
  ['skill'],
  ['actions', 'assert'],
  ['mission'],
  ['plan', 'plano.json'],
  ['next'],
  ['status'],
]

/** Render the exact synthetic inputs and argument list exercised by the check. */
export function exampleText() {
  const json = (data: unknown) => '```json\n' + JSON.stringify(data, null, 2) + '\n```'
  return [
    'Na raiz do checkout, após o build, crie uma pasta vazia de QA chamada exemplo-cli fora do repositório, ao lado dele. Salve os dois arquivos na pasta de QA. O ensaio usa uma pasta temporária equivalente e não chama o navegador nem acessa a URL.',
    '**mission.json**',
    json(mission),
    '**plano.json**',
    json(plan),
    '```sh\n' +
      commands
        .map(
          (args) =>
            'node src/cli.mjs --root ../exemplo-cli ' +
            args
              .map((value) => (value === 'plano.json' ? '../exemplo-cli/plano.json' : value))
              .join(' '),
        )
        .join('\n') +
      '\n```',
    'Confira a versão do pacote, o protocolo, a skill e a descrição de assert. A missão deve manter seus limites. Em plan e next, o risco R1 deve aparecer com prioridade alta e duas execuções disponíveis. Em status, R1 deve constar em candidates e runs deve continuar vazio.',
  ].join('\n\n')
}

function object(value: unknown): Record<string, unknown> {
  assert.ok(isRecord(value))
  return value
}

function checkJson(command: string, output: string) {
  const result = object(JSON.parse(output))
  if (command === 'mission') return assert.deepEqual(result, mission)
  const entries = command === 'status' ? result.candidates : result.cases
  assert.ok(Array.isArray(entries))
  assert.equal(entries.length, 1)
  const risk = object(entries[0])
  assert.equal(risk.id, 'R1')
  assert.equal(risk.title, plan.risks[0]?.title)
  assert.equal(risk.priority, 'high')
  if (command === 'status') assert.deepEqual(result.runs, [])
  else assert.equal(object(result.left).runs, 2)
}

function checkOutput(root: string, command: string, output: string, version: string) {
  if (command === '--version') return assert.equal(output, 'V' + version)
  if (command === 'actions') {
    assert.match(output, /^\| `assert` \|/m)
    assert.match(output, /Asserções/)
    return
  }
  if (command === 'skill' || command === 'help') {
    const path = command === 'help' ? 'references/protocolo.md' : 'SKILL.md'
    return assert.equal(
      output,
      readFileSync(join(root, 'skills/qa-investigar', path), 'utf8').trim(),
    )
  }
  checkJson(command, output)
}

/** Run only the curated arguments with no shell, never text contributed by a Markdown file. */
export function verifyExamples(root: string, contracts: Contracts) {
  const directory = mkdtempSync(join(tmpdir(), 'qa-docs-'))
  try {
    writeFileSync(join(directory, 'mission.json'), JSON.stringify(mission))
    writeFileSync(join(directory, 'plano.json'), JSON.stringify(plan))
    for (const args of commands) {
      const command = args[0]
      assert.ok(command && contracts.commands.has(command))
      const parameters = args.map((item) => (item === 'plano.json' ? join(directory, item) : item))
      const result = spawnSync(
        process.execPath,
        ['src/cli.mjs', '--root', directory, ...parameters],
        { cwd: root, timeout: 15000, encoding: 'utf8' },
      )
      assert.ifError(result.error)
      assert.equal(result.status, 0, command + ' ' + result.stderr + ' (run npm run build first)')
      checkOutput(root, command, result.stdout.trim(), contracts.manifest.version)
    }
    return commands.length
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}
