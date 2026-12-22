import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { test, type TestContext } from 'node:test'

import { buildContext } from '../../src/context/index.js'
import { present } from '../support/fixtures.js'

const plainKeys = ['endLine', 'kind', 'source', 'startLine', 'text']
const long = (prefix: string, length = 400) => `${prefix} ${'x'.repeat(length)}`

async function workspace(t: TestContext, files: Record<string, string[]>) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'qa-clipping-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  for (const [name, lines] of Object.entries(files))
    await writeFile(path.join(root, name), lines.join('\n'))
  return root
}

function explore(root: string, sources: string[], limit = 100_000) {
  const mission = { mode: 'explore', prompt: 'checkout retry', sources }
  return buildContext({ root, mission, limit })
}

test('marks only the cut window with the absolute line of its first long line', async (t) => {
  const lines = ['one', 'two', 'three', 'four', 'five', 'six']
  lines.push('checkout', 'short', long('first'), 'short', long('second'), 'last')
  const root = await workspace(t, { 'a.txt': lines })
  const excerpts = present((await explore(root, ['a.txt'])).excerpts)
  const whole = present(excerpts.find(({ startLine }) => startLine === 1))
  const cut = present(excerpts.find(({ startLine }) => startLine === 7))
  assert.deepEqual(Object.keys(whole).sort(), plainKeys)
  assert.deepEqual(cut.clipped, { resumeLine: 9 })
  assert.equal(cut.endLine, 12)
})

const fallbacks = [
  { name: 'dropped later lines', head: ['checkout short'], resumeLine: 8, endLine: 7 },
  { name: 'a long first line', head: [long('checkout', 250)], resumeLine: 7, endLine: 7 },
  { name: 'a blank first line', head: ['', 'checkout'], resumeLine: 8, endLine: 7 },
]

for (const { name, head, resumeLine, endLine } of fallbacks) {
  test(`marks the budget fallback for ${name}`, async (t) => {
    const body = Array.from({ length: 6 - head.length }, () => long('filler', 290))
    const root = await workspace(t, { 'a.txt': ['', '', '', '', '', '', ...head, ...body] })
    const result = await explore(root, ['a.txt'], 900)
    const excerpt = present(result.excerpts?.[0])
    assert.equal(excerpt.startLine, 7)
    assert.equal(excerpt.endLine, endLine)
    assert.equal(excerpt.text, present(head[0]).slice(0, 180))
    assert.deepEqual(excerpt.clipped, { resumeLine })
    assert.ok(JSON.stringify(result).length <= 900)
  })
}

test('never drops a previously fitting first line to make room for a hint', async (t) => {
  const text = 'checkout ' + 'campo '.repeat(70)
  const root = await workspace(t, { 'a.txt': [text] })
  const result = await explore(root, ['a.txt'], 520)
  const excerpt = present(result.excerpts?.[0])
  assert.equal(excerpt.text, text.slice(0, 180))
  assert.equal(result.truncated, true)
  assert.ok(JSON.stringify(result).length <= 520)
})

test('points to the next line when an unselected window contains a qualification', async (t) => {
  const lines = ['one', 'two', 'three', 'four', 'five', 'checkout discount', 'Except on Sundays']
  const root = await workspace(t, { 'a.txt': lines })
  const result = await explore(root, ['a.txt'])
  assert.equal(result.excerpts?.length, 1)
  assert.deepEqual(result.excerpts?.[0]?.clipped, { resumeLine: 7 })
})

test('stays within each limit and signals cuts locally or with the global warnings', async (t) => {
  const files: Record<string, string[]> = {
    'a.txt': ['checkout', long('retry'), 'end'],
    'b.txt': ['', long('checkout', 200), long('retry', 200)],
    'c.txt': ['checkout retry', 'complete'],
  }
  const root = await workspace(t, files)
  let cuts = 0
  for (let limit = 200; limit <= 3000; limit += 25) {
    const result = await explore(root, Object.keys(files), limit)
    assert.ok(JSON.stringify(result).length <= limit)
    for (const excerpt of result.excerpts ?? []) {
      const original = present(files[excerpt.source]).join('\n')
      const cut = excerpt.text !== original
      if (cut && !excerpt.clipped) {
        const warned = result.gaps?.some(
          (gap) => gap.code === 'source-excerpts-clipped' && gap.source === excerpt.source,
        )
        assert.ok(result.truncated || warned, `${excerpt.source} at ${limit}`)
      } else {
        assert.equal(excerpt.clipped !== undefined, cut, `${excerpt.source} at ${limit}`)
      }
      if (cut) cuts++
    }
  }
  assert.ok(cuts > 0)
})

test('keeps redaction on a marked excerpt', async (t) => {
  const lines = ['password = "generic-test-password"', long('checkout')]
  const root = await workspace(t, { 'a.txt': lines })
  const result = await explore(root, ['a.txt'])
  assert.deepEqual(present(result.excerpts?.[0]).clipped, { resumeLine: 2 })
  assert.doesNotMatch(JSON.stringify(result), /generic-test-password/)
})

test('does not change ranking when an excerpt is cut', async (t) => {
  const sources = ['a.txt', 'b.txt']
  const short = await workspace(t, { 'a.txt': ['checkout'], 'b.txt': ['checkout retry'] })
  const cut = await workspace(t, { 'a.txt': ['checkout'], 'b.txt': [long('checkout retry')] })
  const results = [await explore(short, sources), await explore(cut, sources)]
  const [before, after] = results.map((result) => present(result.excerpts))
  const order = (excerpts: typeof before) =>
    present(excerpts).map(({ source, startLine }) => [source, startLine])
  assert.deepEqual(order(after), order(before))
  assert.deepEqual(
    present(after).map(({ clipped }) => clipped),
    [{ resumeLine: 1 }, undefined],
  )
})
