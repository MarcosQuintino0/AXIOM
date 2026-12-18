import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const repo = fileURLToPath(new URL('../..', import.meta.url))
const skills = ['qa-automatizar', 'qa-automatizar-api'] as const

function read(skill: string, file: string) {
  return readFileSync(join(repo, 'skills', skill, file), 'utf8')
}

function tools(skill: string): string[] {
  return (JSON.parse(read(skill, 'contracts/capabilities.json')) as { tools: string[] }).tools
}

function contextCalls(text: string) {
  return [...text.matchAll(/npm run --silent ([\w:]+) -- (\w+) [^`]*?\b(plan|investigate) "/g)]
}

test('automation skills consult the declared local knowledge script with the planning profile', () => {
  const scripts = (JSON.parse(readFileSync(join(repo, 'package.json'), 'utf8')) as {
    scripts: Record<string, string>
  }).scripts
  assert.ok(scripts['knowledge:local'])
  for (const skill of skills) {
    const calls = contextCalls(read(skill, 'SKILL.md'))
    assert.ok(calls.length > 0, skill + ' must state how the criterion is received')
    for (const [, script, command, profile] of calls) {
      assert.equal(script, 'knowledge:local', skill)
      assert.equal(command, 'context', skill + ' reads the base only through context')
      assert.equal(profile, 'plan', skill)
    }
    assert.ok(tools(skill).includes('knowledge:local'), skill + ' must declare knowledge:local')
  }
})

test('automation skills never instruct writes to the knowledge base or coverage map', () => {
  for (const skill of skills) {
    const text = read(skill, 'SKILL.md')
    assert.doesNotMatch(text, /knowledge(?::local)? -- (inventory|preview|apply|record|update)\b/)
    assert.doesNotMatch(text, /product-map[^`\n]* (record|plan-record)\b/)
  }
  const api = read('qa-automatizar-api', 'SKILL.md')
  assert.match(api, /delegação de \[qa-automatizar\]/)
  assert.match(api, /`unavailable` significa cobertura desconhecida/)
  const decision = read('qa-automatizar', 'SKILL.md')
  assert.match(decision, /Critério sem revisão aprovada não gera teste permanente/)
  assert.match(decision, /não grava no acervo nem no mapa/)
})
