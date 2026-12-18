import assert from 'node:assert/strict'
import { test } from 'node:test'

import { read } from '../../src/core/store.js'
import { suite } from '../../src/modules/suite.js'
import { record } from '../support/fixtures.js'
import { fixedProject } from '../support/lifecycle-recheck.js'

test('the persisted suite distinguishes a reproduced divergence from a confirmed regression', async (t) => {
  const { ctx } = await fixedProject(t)
  const list = await suite(ctx)
  assert.deepEqual(list.accounting.selected, ['F1'])
  assert.equal(list.accounting.conclusion, 'not-run')
  const result = await suite(ctx, {
    findings: ['F1'],
    execute: true,
    synthetic: true,
    version: 'v1',
    url: ctx.mission.url,
  })
  assert.ok('file' in result)
  const saved = record(read(result.file))
  assert.deepEqual(saved.accounting, result.accounting)
  assert.deepEqual(result.accounting.executed, ['F1'])
  assert.deepEqual(result.accounting.remaining, [])
  assert.deepEqual(result.accounting.outcomes['central-mismatch'], ['F1'])
  assert.equal(result.accounting.conclusion, 'needs-confirmation')
  assert.equal(result.accounting.regressionConfirmed, false)
  assert.equal(saved.passed, false)
  assert.equal(typeof saved.finished, 'string')
})
