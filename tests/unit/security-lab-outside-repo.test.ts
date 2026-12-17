import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

/**
 * The vulnerable training lab lives in the operator's folder, outside this repository, together with
 * its own network-isolation test. This guard keeps intentionally insecure code from coming back.
 */
const root = new URL('../../', import.meta.url)
const tracked = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' })
  .split('\n')
  .filter(Boolean)
const read = (path: string) => readFileSync(new URL(path, root), 'utf8')

test('the repository tracks no security lab folder', () => {
  assert.deepStrictEqual(
    tracked.filter((path) => path.startsWith('labs/')),
    [],
  )
})

test('no tracked compose file describes an intentionally vulnerable lab', () => {
  for (const path of tracked.filter((item) => /(^|\/)(docker-)?compose\.ya?ml$/.test(item)))
    assert.doesNotMatch(read(path), /inseguro de prop[oó]sito|intentionally vulnerable/i, path)
})

test('the lab guide points to the operator folder instead of a repository path', () => {
  const guide = read('docs/seguranca/laboratorio.md')
  assert.match(guide, /fora do projeto/)
  assert.doesNotMatch(guide, /labs\/seguranca/)
})
