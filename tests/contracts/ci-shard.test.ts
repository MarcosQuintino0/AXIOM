import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

import { compact } from '../../scripts/ci/coverage.js'
import { publish } from '../../scripts/ci/plan.js'
import { weights } from '../../scripts/ci/shard.js'
import { split } from '../../scripts/ci/split.js'

const c8 = createRequire(import.meta.url).resolve('c8/bin/c8.js')

test('every file lands in exactly one part even with missing or unusable durations', () => {
  const alone = 'tests/contracts/consumer-install.test.ts'
  const files = [alone, 'b', 'c', 'd', 'e', 'new']
  for (const bad of ['abc', {}, null, -5, 0, Number.NaN]) {
    const saved = { linux: { [alone]: bad, b: bad, c: 9, d: bad } }
    for (const platform of ['linux', 'windows'] as const)
      for (const parts of [1, 2, 8]) {
        const found = split(files, weights(files, platform, saved), parts)
        assert.equal(found.length, parts)
        assert.deepEqual(found.flat().sort(), [...files].sort(), String(bad))
      }
  }
})

test('joins the raw coverage of a part and keeps only measured sources', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'qa-ci-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const input = join(root, 'raw')
  mkdirSync(input)
  const url = (path: string) => pathToFileURL(join(root, path)).href
  writeFileSync(join(input, 'c.json'), '{"result":[{"url":"node:fs"}]}')
  for (const name of ['a.json', 'b.json'])
    writeFileSync(
      join(input, name),
      JSON.stringify({
        result: [{ url: url('src/a.ts') }, { url: url('node_modules/x.js') }],
        'source-map-cache': { [url('src/a.ts')]: { data: null }, [url('other.js')]: {} },
      }),
    )
  compact(root, input, join(root, 'out'), 'part')
  const read = (name: string): unknown => JSON.parse(readFileSync(join(root, 'out', name), 'utf8'))
  assert.deepEqual(read('part-a.json'), { result: [{ url: url('src/a.ts') }] })
  assert.deepEqual(read('part-maps.json'), {
    result: [],
    'source-map-cache': { [url('src/a.ts')]: { data: null } },
  })
})

/** Run each call in its own process and return the folders of raw coverage. */
function processes(root: string, calls: string[]) {
  const source = pathToFileURL(join(root, 'src', 'a.mjs')).href
  return calls.map((call, index) => {
    const folder = join(root, 'raw' + String(index))
    const script = `const { f } = await import('${source}'); ${call}`
    execFileSync(process.execPath, ['--input-type=module', '-e', script], {
      env: { ...process.env, NODE_V8_COVERAGE: folder },
    })
    return folder
  })
}

function branches(root: string, raw: string) {
  const reports = raw + '-report'
  const options = ['--temp-directory', raw, '--reports-dir', reports, '--reporter', 'json']
  execFileSync(process.execPath, [c8, 'report', ...options, '--include', 'src/**'], { cwd: root })
  const text = readFileSync(join(reports, 'coverage-final.json'), 'utf8')
  // type rationale: the report c8 just wrote, read only for its branch counters.
  const file = Object.values(JSON.parse(text) as Record<string, { b: object }>)[0]
  const arms = Object.values(file?.b ?? {}).flat()
  return { covered: arms.filter(Boolean).length, total: arms.length }
}

test('coverage split into parts equals the coverage of a single run', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'qa-ci-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  mkdirSync(join(root, 'src'))
  const code = `export function f(a, b) {
  if (a) {
    if (b) return 1
    return 2
  }
  return b ? 3 : 4
}
`
  writeFileSync(join(root, 'src', 'a.mjs'), code)
  const runs = processes(root, ['f(1, 1)', 'f(1, 0)', 'f(0, 1)'])
  const [single, joined] = [join(root, 'single'), join(root, 'joined')]
  mkdirSync(single)
  runs.forEach((folder, index) => {
    for (const name of readdirSync(folder))
      copyFileSync(join(folder, name), join(single, `${String(index)}-${name}`))
  })
  // Two processes in the first part and one in the second is what exposed invented branches.
  const first = join(root, 'first')
  mkdirSync(first)
  for (const folder of runs.slice(0, 2))
    for (const name of readdirSync(folder)) copyFileSync(join(folder, name), join(first, name))
  compact(root, first, joined, 'one')
  compact(root, runs[2] ?? '', joined, 'two')
  assert.deepEqual(branches(root, joined), branches(root, single))
})

test('publishes the plan for the other jobs and weighs files by system', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'qa-ci-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const output = join(root, 'output')
  publish({ mode: 'mudanca', windows: false, tests: 'all', shards: [1] }, output, 5)
  assert.match(readFileSync(output, 'utf8'), /mode=mudanca\nwindows=false\nshards=\[1\]\nstarted=5/)
  const alone = 'tests/contracts/consumer-install.test.ts'
  const saved = { linux: { [alone]: 8, b: 8 }, windows: { [alone]: 4, b: 4 } }
  assert.deepEqual(weights([alone, 'b'], 'linux', saved), { [alone]: 8, b: 2 })
  assert.deepEqual(weights([alone, 'b'], 'windows', saved), { [alone]: 4, b: 1 })
  assert.deepEqual(weights(['b'], 'windows', { linux: { b: 8 } }), { b: 2 })
  assert.deepEqual(weights(['b'], 'linux', {}), {})
})
