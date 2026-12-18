import assert from 'node:assert/strict'
import { appendFileSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'

import { lifecycle } from '../../src/modules/lifecycle.js'
import type { EffectObserver } from '../../src/modules/lifecycle/effect-proof.js'
import { release } from '../../src/modules/release.js'
import { suite } from '../../src/modules/suite.js'
import { field, stringValue } from '../support/fixtures.js'
import { fixedProject, releaseInput } from '../support/lifecycle-recheck.js'

const rule = {
  source: 'approved-projection',
  target: 'subject-alpha',
  from: 'draft',
  to: 'complete',
  protected: ['unrelated'],
}
const operation = 'synthetic-operation'

function observe(writer: string, phases: string[]): EffectObserver {
  return {
    operation,
    async observe({ phase, finding, version }) {
      phases.push([phase, finding, version].join('/'))
      const changed = phase === 'after'
      return {
        source: rule.source,
        states: [
          { key: rule.target, value: changed ? rule.to : rule.from },
          { key: 'unrelated', value: 'stable' },
        ],
        events: changed
          ? [{ key: rule.target, before: rule.from, after: rule.to, operation: writer }]
          : [],
      }
    },
  }
}

test('a successful screen alone cannot restore credit when a separate effect is required', async (t) => {
  const { ctx, setup } = await fixedProject(t)
  assert.equal(release(ctx, releaseInput()).entries[0]?.retest?.scope, 'original-comparison')
  const input = await lifecycle(ctx, 'retest', 'F1')
  const request = {
    url: field(field(input, 'fixed'), 'url'),
    version: 'v2',
    setup: 'Restore sample',
    prerequisites: [setup],
  }
  ctx.mission.retestEffects = { F1: structuredClone(rule) }
  const draft = () => release(ctx, releaseInput())
  assert.throws(draft, /comprovação independente/)
  const missing = await lifecycle(ctx, 'retest', 'F1', request)
  assert.equal(field(missing, 'status'), 'retest-inconclusive')
  assert.throws(draft, /reteste vigente/)
  const other = await lifecycle(
    { ...ctx, effectObserver: observe('another-writer', []) },
    'retest',
    'F1',
    request,
  )
  assert.equal(field(other, 'status'), 'retest-inconclusive')
  assert.equal(field(field(other, 'effect'), 'status'), 'unknown')
  assert.throws(draft, /reteste vigente/)
  const phases: string[] = []
  const proof = await lifecycle(
    { ...ctx, effectObserver: observe(operation, phases) },
    'retest',
    'F1',
    request,
  )
  assert.deepEqual(phases, ['before/F1/v2', 'after/F1/v2'])
  assert.equal(field(proof, 'status'), 'fixed')
  assert.equal(field(field(proof, 'effect'), 'status'), 'supported')
  assert.equal(draft().entries.length, 1)
  assert.deepEqual(draft().entries[0]?.retest, {
    version: 'v2',
    resultHash: field(field(proof, 'verification'), 'resultHash'),
    scope: 'observed-transition',
  })
  assert.match(
    readFileSync(join(ctx.dir, 'release.md'), 'utf8'),
    /Reteste v2 · comparação e efeito observado/,
  )
  const receipt = stringValue(field(proof, 'receipt'))
  const path = join(ctx.dir, 'bugs', 'F1', dirname(receipt), 'effect.json')
  assert.doesNotMatch(
    readFileSync(path, 'utf8'),
    /subject-alpha|synthetic-operation|approved-projection/,
  )
  ctx.mission.retestEffects = {}
  assert.throws(draft, /comprovação independente/)
  ctx.mission.retestEffects = { F1: { ...rule, to: 'other' } }
  assert.throws(draft, /comprovação independente/)
  ctx.mission.retestEffects = { F1: rule }
  appendFileSync(path, ' ')
  assert.throws(draft, /comprovação independente/)
  await assert.rejects(suite(ctx), /comprovação independente/)
  await assert.rejects(
    lifecycle(ctx, 'automate', 'F1', { synthetic: true }),
    /comprovação independente/,
  )
})
