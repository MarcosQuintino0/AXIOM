import assert from 'node:assert/strict'
import { readFileSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

import { lifecycle } from '../../src/modules/lifecycle.js'
import { suite } from '../../src/modules/suite.js'
import { automationInput, fixedProject } from '../support/lifecycle-recheck.js'

test('a regression approved under the former package name stays valid after the rename', async (t) => {
  const { ctx } = await fixedProject(t, false, 'qa-intelligence')
  const file = join(ctx.root, 'qa-regressions', 'f1.test.mjs')
  const approved = readFileSync(file, 'utf8')
  assert.match(approved, /from 'qa-intelligence\/regression'/)

  // The project now has no package under the former name, as after a clean installation.
  unlinkSync(join(ctx.root, 'node_modules', 'qa-intelligence'))
  assert.deepEqual(
    (await suite(ctx)).selection.map(({ id }) => id),
    ['F1'],
  )
  unlinkSync(file)
  await lifecycle(ctx, 'automate', 'F1', automationInput)
  assert.equal(readFileSync(file, 'utf8'), approved)
})

test('a project installed under the current name gets tests that import it', async (t) => {
  const { ctx } = await fixedProject(t, false, 'axiom-qa')
  const source = readFileSync(join(ctx.root, 'qa-regressions', 'f1.test.mjs'), 'utf8')
  assert.match(source, /from 'axiom-qa\/regression'/)
})
