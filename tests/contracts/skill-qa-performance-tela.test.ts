import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { performanceCommand } from '../../src/cli/performance.js'
import { parseFindings } from '../../src/modules/performance/report/findings.js'
import {
  parseScreenFindings,
  parseWholeScreens,
} from '../../src/modules/performance/report/screen-findings.js'
import { Problems } from '../../src/modules/performance/report/shape.js'
import { parseScreenScript } from '../../src/modules/performance/screen/script.js'
import { parseScreenMission } from '../../src/modules/performance/shared/mission-schema.js'

const read = (path: string) => readFileSync(new URL('../../' + path, import.meta.url), 'utf8')

const TELA = 'skills/qa-performance-tela'
const skill = read(TELA + '/SKILL.md')
const entry = read('skills/qa-performance/SKILL.md')
const joint = 'skills/qa-performance/references/conjunto.md'
const manuals = [
  TELA + '/SKILL.md',
  TELA + '/references/roteiro.md',
  joint,
  'docs/performance/modulo.md',
]

/** JSON blocks of a reference, so the examples shown to the agent stay valid. */
const examples = (path: string): string[] =>
  [...read(path).matchAll(/```json\r?\n([\s\S]*?)```/gu)].map((match) => match[1]!)

const example = (path: string, index = 0): unknown => JSON.parse(examples(path)[index]!) as unknown

test('qa-performance-tela keeps the product read-only and stays short', () => {
  assert.match(skill, /somente leitura: nunca altere seus arquivos/u)
  assert.match(skill, /nunca recebe commit, push ou publicação/u)
  assert.match(skill, /sem produção e sem carga/u)
  assert.match(skill, /no máximo uma vez/u)
  assert.match(skill, /\*\*Não leia\*\*/u)
  assert.ok(Buffer.byteLength(skill.replaceAll('\r', '')) <= 6500, 'loaded on every analysis')
})

test('the entry routes to the screen skill and to the joint reference', () => {
  assert.match(entry, /qa-performance-tela\/SKILL\.md/u)
  assert.match(entry, /references\/conjunto\.md/u)
  assert.match(read(joint), /nunca a soma/u)
})

test('every performance command and flag shown to the agent exists in the CLI', async () => {
  const usage = await performanceCommand(['--help'], process.cwd())
  const shown = manuals.flatMap((path) => [
    ...read(path).matchAll(/qa performance ([a-z-]+)([^`\n]*)/gu),
  ])
  assert.ok(shown.length > 5)
  for (const [command, stage, rest = ''] of shown) {
    assert.match(usage, new RegExp(`(?<![a-z-])${stage!}(?![a-z-])`, 'u'), command)
    for (const [flag] of rest.matchAll(/--[a-z-]+/gu))
      assert.ok(flag === '--missao' || usage.includes(flag), command)
  }
})

test('the screen mission and script examples are accepted by the parsers', () => {
  const path = TELA + '/references/roteiro.md'
  assert.deepEqual(parseScreenMission(example(path)).problems, [])
  const script = parseScreenScript({ ...(example(path, 1) as object), api: 'GET /api/orders' })
  assert.ok(script.conferir.length && script.estados.length)
})

test('the screen findings example and the whole screen entry are accepted', () => {
  const problems = new Problems()
  const file = example(TELA + '/references/achados.md')
  parseFindings(file, problems)
  assert.equal(parseScreenFindings(file, problems).length, 1)
  const whole = JSON.parse(`{ ${examples(joint)[0]!} }`) as unknown
  assert.equal(parseWholeScreens(whole, problems).length, 1)
  assert.deepEqual(problems.list, [])
})

test('the screen cases refuse production and promise no gain', () => {
  const cases = JSON.parse(read('evals/skills/qa-performance-tela/cases.json')) as {
    input?: { environment: string }
    output?: { status: string; proven: number }
  }[]
  const remote = cases.find((item) => item.input?.environment === 'remote')
  assert.equal(remote?.output?.status, 'blocked')
  assert.equal(remote.output.proven, 0)
})
