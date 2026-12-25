import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { dataHome } from '../../src/core/shared/data-home.js'

test('private data follows the owner through the change of folder name', (t) => {
  const user = mkdtempSync(join(tmpdir(), 'qa-home-'))
  t.after(() => rmSync(user, { recursive: true, force: true }))
  const current = join(user, '.axiom')
  const former = join(user, '.qa-intelligence')
  assert.equal(dataHome(user), current, 'a new computer starts with the current name')

  mkdirSync(former)
  assert.equal(dataHome(user), former, 'existing data is not left behind')

  mkdirSync(current)
  assert.equal(dataHome(user), current, 'the current name wins when both exist')

  // After the owner renames the folder, the former name may point to it for older versions.
  rmSync(former, { recursive: true })
  symlinkSync(current, former, 'junction')
  writeFileSync(join(dataHome(user), 'fila.json'), 'nova')
  assert.equal(readFileSync(join(former, 'fila.json'), 'utf8'), 'nova')
})
