import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { scopedPath } from '../../src/context/safety.js'

test('resolves both sides of the session boundary when a temporary parent has an alias', async (context) => {
  const folder = mkdtempSync(join(tmpdir(), 'qa-parent-'))
  context.after(() => rmSync(folder, { recursive: true, force: true }))
  const parent = join(folder, 'long directory')
  const alias = join(folder, 'alias')
  const workspace = join(parent, 'workspace')
  const root = join(alias, 'workspace')
  mkdirSync(workspace, { recursive: true })
  writeFileSync(join(workspace, 'record.txt'), 'fixture')
  writeFileSync(join(parent, 'outside.txt'), 'out of scope')
  symlinkSync(parent, alias, 'junction')
  symlinkSync(parent, join(workspace, 'linked'), 'junction')
  assert.equal(await scopedPath(root, 'record.txt'), join(root, 'record.txt'))
  await assert.rejects(scopedPath(root, '../outside.txt'), /outside-root/)
  await assert.rejects(scopedPath(root, 'linked/outside.txt'), /symbolic-link/)
  await assert.rejects(scopedPath(alias, 'outside.txt'), /symbolic-link/)
})
