import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

import type { RunContext } from '../../src/core/types.js'
import { release } from '../../src/modules/release.js'
import { suite } from '../../src/modules/suite.js'
import { fixedProject, queriedStatus, releaseInput } from '../support/lifecycle-recheck.js'

function releaseFiles(ctx: RunContext): Buffer[] {
  return ['release.json', 'release.md'].map((name) => readFileSync(join(ctx.dir, name)))
}

test('an approved retest credits its own release but not a later divergent version', async (t) => {
  const { ctx } = await fixedProject(t)
  assert.equal(await queriedStatus(ctx), 'fixed')
  const notes = release(ctx, releaseInput('v2'))
  assert.deepEqual(
    notes.entries.map(({ finding, retest }) => [finding, retest?.version, retest?.scope]),
    [['F1', 'v2', 'original-comparison']],
  )
  const published = releaseFiles(ctx)
  assert.throws(() => release(ctx, releaseInput('v3')), /Reteste ausente para esta versão/)
  assert.deepEqual(releaseFiles(ctx), published)
  assert.equal(await queriedStatus(ctx), 'fixed')
  assert.ok((await suite(ctx)).selection.some(({ id }) => id === 'F1'))
})
