import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { descriptors } from '../../scripts/tool-catalog/descriptors.js'

const repo = fileURLToPath(new URL('../..', import.meta.url))

function skillTools(name: string): string[] {
  const file = join(repo, 'skills', name, 'contracts', 'capabilities.json')
  return (JSON.parse(readFileSync(file, 'utf8')) as { tools: string[] }).tools
}

test('product-map declares the plan store and index writes of plan-record and index-rebuild', () => {
  const tool = descriptors(repo).find((entry) => entry.id === 'product-map')
  assert.ok(tool, 'product-map descriptor is missing')
  assert.ok(tool.effects.includes('library-write'))
  assert.ok(tool.resources.includes('library'))
  // Writes stay local: no remote or session effect is declared for the map.
  assert.ok(!tool.effects.some((effect) => effect.startsWith('optional-remote')))
})

test('skills that call product-map directly list it in their contract', () => {
  // qa-impacto reaches the criterion query through its documented direct lookup link.
  const calls = {
    'qa-planejar': 'product-map',
    'qa-impacto': 'mapa-cobertura.md#consultar-um-crit',
    'qa-inteligencia': 'product-map',
  }
  for (const [skill, marker] of Object.entries(calls)) {
    const text = readFileSync(join(repo, 'skills', skill, 'SKILL.md'), 'utf8')
    assert.ok(text.includes(marker), skill + ' no longer calls product-map')
    assert.ok(skillTools(skill).includes('product-map'), skill + ' omits product-map')
  }
})
