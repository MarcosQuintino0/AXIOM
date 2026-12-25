import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { installedPackage } from '../../src/modules/lifecycle/package-name.js'

function install(folder: string, name: string) {
  const target = join(folder, 'node_modules', name)
  mkdirSync(target, { recursive: true })
  writeFileSync(join(target, 'package.json'), '{}')
}

test('a generated test imports the package nearest to the QA project', (t) => {
  const parent = mkdtempSync(join(tmpdir(), 'qa-package-'))
  t.after(() => rmSync(parent, { recursive: true, force: true }))
  const project = join(parent, 'qa')
  mkdirSync(project)
  assert.equal(installedPackage(project), 'axiom-qa', 'nothing installed yet')

  install(parent, 'axiom-qa')
  install(project, 'qa-intelligence')
  assert.equal(installedPackage(project), 'qa-intelligence', 'the parent folder must not win')

  install(project, 'axiom-qa')
  assert.equal(installedPackage(project), 'axiom-qa', 'the current name wins side by side')
})
