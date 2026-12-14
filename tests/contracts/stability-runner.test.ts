import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

test('the stability runner cannot count an empty file as a real case', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'qa-repeat-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  writeFileSync(join(root, 'empty.mjs'), 'export {}')
  writeFileSync(join(root, 'real.mjs'), "import test from 'node:test';test('actual',()=>{})")
  writeFileSync(
    join(root, 'suite.mjs'),
    "import {describe} from 'node:test';describe('empty suite',()=>{})",
  )
  const runner = pathToFileURL(join(process.cwd(), 'scripts/stability/runner.ts')).href
  const script = join(root, 'check.mjs')
  writeFileSync(
    script,
    'import {repeat} from ' +
      JSON.stringify(runner) +
      ';const rows=await repeat(process.argv.slice(2));console.log(JSON.stringify([...rows]))',
  )
  const env = { ...process.env }
  delete env.NODE_TEST_CONTEXT
  const child = spawnSync(
    process.execPath,
    [
      '--import',
      'tsx',
      script,
      join(root, 'suite.mjs'),
      join(root, 'empty.mjs'),
      join(root, 'real.mjs'),
    ],
    { encoding: 'utf8', env },
  )
  assert.equal(child.status, 0, child.stderr)
  assert.match(child.stdout, /suite.mjs \(no test cases\)","disabled"/)
  assert.match(child.stdout, /actual","passed"/)
  assert.match(child.stdout, /empty.mjs \(no test cases\)","disabled"/)
})
