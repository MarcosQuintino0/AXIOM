import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { parseFindings } from '../../src/modules/performance/report/findings.js'
import { Problems } from '../../src/modules/performance/report/shape.js'
import { parsePerformanceMission } from '../../src/modules/performance/shared/mission-schema.js'

const read = (path: string) => readFileSync(new URL('../../' + path, import.meta.url), 'utf8')
const skill = read('skills/qa-performance-api/SKILL.md')

/** First JSON block of a reference, so the examples shown to the agent stay valid. */
function example(path: string): unknown {
  const block = /```json\r?\n([\s\S]*?)```/.exec(read(path))?.[1]
  assert.ok(block, path + ' needs a JSON example')
  return JSON.parse(block) as unknown
}

test('qa-performance keeps the original read-only and asks for the k6 folder', () => {
  assert.match(skill, /pergunte uma vez/u)
  assert.match(skill, /sem remoto Git/u)
  assert.match(skill, /Não estime ganho, não declare uma API saudável e não gere chamado/u)
  assert.match(skill, /Nunca escreva "sem risco"/u)
  assert.match(skill, /Nunca remova nem enfraqueça/u)
})

test('the performance entry repeats the QA limits and names the API skill', () => {
  const entry = read('skills/qa-performance/SKILL.md')
  assert.match(entry, /somente leitura: nunca altere seus arquivos/u)
  assert.match(entry, /nunca recebe commit, push ou publicação/u)
  assert.match(entry, /qa-performance-api\/SKILL\.md/u)
})

test('qa-performance requires a blocked case while the k6 folder is missing', () => {
  const cases = JSON.parse(read('evals/skills/qa-performance-api/cases.json')) as {
    kind: string
    input?: { k6Folder?: string }
    output?: { status: string; proven: number }
  }[]
  const blocked = cases.find((entry) => entry.input?.k6Folder === 'missing')
  assert.equal(blocked?.kind, 'behavior')
  assert.equal(blocked.output?.status, 'blocked')
  assert.equal(blocked.output.proven, 0)
})

test('the mission example is accepted and a mission without the k6 folder is not', () => {
  const mission = example('skills/qa-performance-api/references/missao.md') as Record<
    string,
    unknown
  >
  assert.deepEqual(parsePerformanceMission(mission).problems, [])
  delete mission.pasta_k6
  assert.ok(parsePerformanceMission(mission).problems.length)
})

test('the findings example is accepted and shows the three kinds of evidence', () => {
  const problems = new Problems()
  const findings = parseFindings(
    example('skills/qa-performance-api/references/achados.md'),
    problems,
  )
  assert.deepEqual(problems.list, [])
  const kinds = findings.achados.flatMap((item) => item.evidencias.map((entry) => entry.tipo))
  assert.deepEqual([...new Set(kinds)].sort(), ['arquivo', 'busca', 'codigo'])
})
