import assert from 'node:assert/strict'
import { test } from 'node:test'

import { systemOf } from '../../src/modules/axiom/missions/agent-prompts.js'

test('all roles separate prose from structured controls and distinguish reports from proof', () => {
  for (const [kind, task] of [
    ['coordinator', 'analyze'],
    ['executor', 'plan'],
    ['executor', 'assess'],
    ['reviewer', 'challenge'],
    ['reviewer', 'judge'],
  ] as const) {
    const system = systemOf({ kind, number: 1, client: 'claude' }, task)
    assert.match(system, /sem Markdown/, task)
    assert.match(system, /campos técnicos/, task)
    assert.match(system, /não tem ferramentas/, task)
    if (task === 'judge' || task === 'assess') {
      assert.match(system, /outros problemas/, task)
      assert.match(system, /crédito na conta/, task)
    }
  }
})
