import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const repo = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const read = (skill: string, file: string) =>
  readFileSync(join(repo, 'skills', skill, file), 'utf8')
const tools = (skill: string): unknown[] => {
  const profile = JSON.parse(read(skill, 'contracts/capabilities.json')) as { tools?: unknown }
  assert.ok(Array.isArray(profile.tools), skill)
  return profile.tools
}

const consumers = ['qa-coordenar', 'qa-investigar', 'qa-explorar', 'qa-comparar', 'qa-forensics']
const restricted = ['qa-seguranca', 'qa-seguranca-codigo', 'qa-seguranca-relatorio']

test('skills that consult the product map declare it and treat plans as references', () => {
  for (const skill of consumers) {
    const text = read(skill, 'SKILL.md')
    assert.match(text, /`product-map plans`/, skill)
    assert.ok(tools(skill).includes('product-map'), `${skill} must declare product-map`)
    assert.match(
      text.split(/\r?\n/).find((line) => line.includes('product-map plans')) ?? '',
      /origem|produtora/,
      `${skill} must reopen the risk at its source`,
    )
    assert.match(text, /avaliação cega/, `${skill} must keep blind evaluation outside the map`)
  }
})

test('only the coordinator records a shared risk and the link neither reserves nor blocks', () => {
  const text = read('qa-coordenar', 'SKILL.md')
  assert.match(text, /plan-preview/)
  assert.match(text, /plan-record` com autorização explícita de escrita/)
  assert.match(text, /Não reserva a tarefa nem cria pré-requisito/)
  for (const skill of [...consumers.filter((name) => name !== 'qa-coordenar'), 'qa-impacto']) {
    const modes = [...read(skill, 'SKILL.md').matchAll(/product-map\s+([a-z-]+)/g)].map(
      (match) => match[1],
    )
    assert.deepEqual(
      [...new Set(modes)].sort(),
      skill === 'qa-impacto' ? ['criterion'] : ['criterion', 'plans'],
      skill,
    )
  }
})

test('security skills stay outside the functional map', () => {
  for (const skill of restricted) {
    assert.doesNotMatch(read(skill, 'SKILL.md'), /product-map|knowledge/, skill)
    assert.ok(!tools(skill).some((id) => id === 'product-map' || id === 'knowledge:local'), skill)
  }
})
