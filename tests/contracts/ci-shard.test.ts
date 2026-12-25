import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

import { compact } from '../../scripts/ci/coverage.js'
import { publish } from '../../scripts/ci/plan.js'
import { weights } from '../../scripts/ci/shard.js'

test('joins the raw coverage of a part and keeps only measured sources', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'qa-ci-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const input = join(root, 'raw')
  mkdirSync(input)
  const url = (path: string) => pathToFileURL(join(root, path)).href
  const script = (path: string, count: number) => ({
    scriptId: '1',
    url: url(path),
    functions: [
      {
        functionName: 'f',
        isBlockCoverage: true,
        ranges: [{ startOffset: 0, endOffset: 9, count }],
      },
    ],
  })
  for (const [name, count] of [
    ['a.json', 1],
    ['b.json', 2],
  ] as const)
    writeFileSync(
      join(input, name),
      JSON.stringify({
        result: [script('src/a.ts', count), script('node_modules/x.js', 1)],
        'source-map-cache': { [url('src/a.ts')]: { data: null }, [url('other.js')]: {} },
      }),
    )
  compact(root, input, join(root, 'out'), 'part.json')
  const joined = JSON.parse(readFileSync(join(root, 'out', 'part.json'), 'utf8')) as {
    result: ReturnType<typeof script>[]
    'source-map-cache': object
  }
  assert.deepEqual(
    joined.result.map((item) => [item.url, item.functions[0]?.ranges[0]?.count]),
    [[url('src/a.ts'), 3]],
  )
  assert.deepEqual(Object.keys(joined['source-map-cache']), [url('src/a.ts')])
})

test('publishes the plan for the other jobs and weighs files by system', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'qa-ci-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const output = join(root, 'output')
  publish({ mode: 'texto', windows: false, tests: ['a'], shards: [1] }, output, 5)
  assert.match(readFileSync(output, 'utf8'), /mode=texto\nwindows=false\nshards=\[1\]\nstarted=5/)
  const reviewed = 'tests/unit/scenarios.test.ts'
  const saved = { linux: { [reviewed]: 10, b: 10 } }
  assert.deepEqual(weights([reviewed, 'b'], 'linux', saved), { [reviewed]: 5, b: 10 })
  assert.deepEqual(weights([reviewed, 'b'], 'windows', saved), saved.linux)
  assert.deepEqual(weights(['b'], 'linux', {}), {})
})
