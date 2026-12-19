import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, describe, it } from 'node:test'

import {
  distributionPath,
  listSkillNames,
  listSkillSources,
  skillFolder,
} from '../../scripts/skill-sources.js'

const temporary: string[] = []
after(() => temporary.forEach((folder) => rmSync(folder, { recursive: true, force: true })))

const checkout = (folders: string[]): string => {
  const root = mkdtempSync(join(tmpdir(), 'qa-skill-sources-'))
  temporary.push(root)
  for (const folder of folders) {
    mkdirSync(join(root, folder), { recursive: true })
    writeFileSync(join(root, folder, 'SKILL.md'), '# synthetic\n')
  }
  return root
}

describe('skill sources', () => {
  it('lists both roots sorted by name and resolves each original', () => {
    const root = checkout(['skills/qa-b', 'engineering-skills/qa-a'])
    assert.deepEqual(listSkillSources(root), [
      { name: 'qa-a', root: 'engineering-skills', folder: 'engineering-skills/qa-a' },
      { name: 'qa-b', root: 'skills', folder: 'skills/qa-b' },
    ])
    assert.deepEqual(listSkillNames(root), ['qa-a', 'qa-b'])
    assert.equal(skillFolder(root, 'qa-a'), join(root, 'engineering-skills', 'qa-a'))
    assert.equal(skillFolder(root, 'qa-b'), join(root, 'skills', 'qa-b'))
  })

  it('falls back to the operational root for an unknown skill', () => {
    const root = checkout([])
    assert.deepEqual(listSkillSources(root), [])
    assert.equal(skillFolder(root, 'qa-missing'), join(root, 'skills', 'qa-missing'))
  })

  it('rejects a skill with an original in each root', () => {
    const root = checkout(['skills/qa-a', 'engineering-skills/qa-a'])
    assert.throws(() => skillFolder(root, 'qa-a'), /qa-a has more than one source/u)
    assert.throws(() => listSkillSources(root), /qa-a has more than one source/u)
  })

  it('maps internal sources to the public distribution path only', () => {
    assert.equal(distributionPath('engineering-skills/qa-a/SKILL.md'), 'skills/qa-a/SKILL.md')
    assert.equal(distributionPath('skills/qa-b/SKILL.md'), 'skills/qa-b/SKILL.md')
    assert.equal(distributionPath('docs/guia.md'), 'docs/guia.md')
  })
})
