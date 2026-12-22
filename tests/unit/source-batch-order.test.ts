import assert from 'node:assert/strict'
import fsPromises, { type FileHandle, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, isAbsolute, join, relative } from 'node:path'
import { test, type TestContext } from 'node:test'
import { setImmediate } from 'node:timers/promises'

import { sourceBatch } from '../../src/context/source-batch.js'

const needle = { terms: ['needle'] }
const windowSize = 8
/** Fails a deadlocked test instead of leaving it pending. */
const bounded = { timeout: 30_000 }

async function workspace(t: TestContext, files: Record<string, string>) {
  const folder = await mkdtemp(join(tmpdir(), 'qa-source-batch-order-'))
  t.after(() => rm(folder, { recursive: true, force: true }))
  const root = join(folder, 'workspace')
  await mkdir(root)
  for (const [name, content] of Object.entries(files)) {
    const file = join(root, name)
    await mkdir(dirname(file), { recursive: true })
    await writeFile(file, content)
  }
  return root
}

/**
 * Observe the files opened under the root, and optionally hold them before the real open.
 * A read is active from the `open` call until its handle's close settles.
 */
function observeReads(t: TestContext, root: string) {
  const opened: string[] = []
  const gates = new Map<string, () => Promise<void>>()
  const closes = new Map<string, PromiseWithResolvers<void>>()
  let active = 0
  let peak = 0

  function closing(name: string) {
    const known = closes.get(name)
    if (known) return known
    const created = Promise.withResolvers<void>()
    closes.set(name, created)
    return created
  }

  const realOpen = fsPromises.open
  const mock = t.mock.method(
    fsPromises,
    'open',
    async (...args: Parameters<typeof realOpen>): Promise<FileHandle> => {
      const inside = relative(root, String(args[0]))
      if (inside.startsWith('..') || isAbsolute(inside)) return realOpen(...args)
      const name = inside.replaceAll('\\', '/')
      opened.push(name)
      peak = Math.max(peak, ++active)
      let handle: FileHandle
      try {
        await gates.get(name)?.()
        handle = await realOpen(...args)
      } catch (error) {
        active--
        throw error
      }
      const close = handle.close.bind(handle)
      handle.close = async () => {
        try {
          await close()
        } finally {
          active--
          closing(name).resolve()
        }
      }
      return handle
    },
  )
  syncBuiltinESMExports()
  t.after(() => {
    mock.mock.restore()
    syncBuiltinESMExports()
  })

  return {
    opened,
    active: () => active,
    peak: () => peak,
    closed: (name: string) => closing(name).promise,
    hold: (name: string, gate: () => Promise<void>) => void gates.set(name, gate),
  }
}

function numbered(count: number) {
  return Array.from({ length: count }, (_, index) => `src/f${index}.ts`)
}

function sourceHits(path: string, ...hits: [number, string][]) {
  return { path, kind: 'source', hits: hits.map(([line, text]) => ({ line, text })) }
}

function redactedContent() {
  const value = 'fake' + '-value-123'
  return `const password = "${value}"\nneedle\n`
}

test('overlaps eight reads and reports them in declared order', bounded, async (t) => {
  const names = numbered(20)
  const root = await workspace(t, Object.fromEntries(names.map((name) => [name, 'needle\n'])))
  const reads = observeReads(t, root)
  const [head = '', ...rest] = names.slice(0, windowSize)
  const windowOpened = Promise.withResolvers<void>()
  const joinWindow = async () => {
    if (reads.opened.length === windowSize) windowOpened.resolve()
    await windowOpened.promise
  }
  let openedAtRelease: string[] = []
  // Every read waits for a full window, so the peak does not depend on disk speed.
  for (const name of rest) reads.hold(name, joinWindow)
  // Only overlapping reads can close the rest of the window while the head is held.
  reads.hold(head, async () => {
    await joinWindow()
    await Promise.all(rest.map(reads.closed))
    openedAtRelease = [...reads.opened]
  })

  const result = await sourceBatch(root, { sources: names }, needle)

  assert.deepEqual(result, {
    complete: true,
    files: names.map((name) => sourceHits(name, [1, 'needle'])),
    gaps: [],
  })
  assert.deepEqual(openedAtRelease.sort(), names.slice(0, windowSize).sort())
  assert.equal(reads.peak(), windowSize)
  assert.equal(reads.active(), 0)
})

test('orders gaps by declaration rather than by read completion', bounded, async (t) => {
  const root = await workspace(t, {
    'src/redacted.ts': redactedContent(),
    'src/long.ts': `needle${'.'.repeat(355)}\n`,
    'src/good.ts': 'needle\n',
  })
  const reads = observeReads(t, root)
  reads.hold('src/redacted.ts', async () => {
    await Promise.all([reads.closed('src/long.ts'), reads.closed('src/good.ts')])
  })
  const sources = ['src/redacted.ts', 'src/missing.ts', 'src/long.ts', 'src/good.ts']

  assert.deepEqual(await sourceBatch(root, { sources }, needle), {
    complete: false,
    files: [sourceHits('src/redacted.ts', [2, 'needle']), sourceHits('src/good.ts', [1, 'needle'])],
    gaps: ['source-redacted', 'source-unavailable', 'line-too-long'],
  })
})

const longLine = 'needle ' + '"\\'.repeat(170)

for (const stop of [
  { gap: 'hit-limit', content: 'needle\n'.repeat(201), line: 'needle' },
  { gap: 'response-limit', content: `${longLine}\n`.repeat(100), line: longLine },
]) {
  test(`stops at ${stop.gap} and awaits reads in flight without their gaps`, bounded, async (t) => {
    const others = numbered(17)
    const root = await workspace(t, {
      'src/head.ts': stop.content,
      'src/redacted.ts': redactedContent(),
      ...Object.fromEntries(others.map((name) => [name, 'needle\n'])),
    })
    const reads = observeReads(t, root)
    const held = others[0] ?? ''
    reads.hold(held, async () => {
      await reads.closed('src/head.ts')
      // Yield one event loop turn so that a result which does not wait would resolve first.
      await setImmediate()
    })
    const sources = ['src/head.ts', 'src/missing.ts', 'src/redacted.ts', ...others]

    const result = await sourceBatch(root, { sources }, needle)

    assert.equal(reads.active(), 0)
    assert.ok(reads.opened.includes(held))
    assert.ok(reads.opened.length <= windowSize)
    assert.equal(result.complete, false)
    assert.deepEqual(result.gaps, [stop.gap])
    const count = result.files[0]?.hits.length ?? 0
    assert.ok(count > 0 && count <= 200)
    if (stop.gap === 'hit-limit') assert.equal(count, 200)
    assert.deepEqual(result.files, [
      sourceHits(
        'src/head.ts',
        ...Array.from({ length: count }, (_, index): [number, string] => [index + 1, stop.line]),
      ),
    ])
  })
}

test('repeats an identical ordered result and reads every file again', bounded, async (t) => {
  const names = numbered(80)
  const matches = (index: number) => index % 3 !== 0
  const root = await workspace(
    t,
    Object.fromEntries(
      names.map((name, index) => [name, matches(index) ? `needle ${index}\n` : 'nothing\n']),
    ),
  )
  const reads = observeReads(t, root)
  const expected = {
    complete: true,
    files: names.flatMap((name, index) =>
      matches(index) ? [sourceHits(name, [1, `needle ${index}`])] : [],
    ),
    gaps: [],
  }

  for (let call = 0; call < 2; call++) {
    assert.deepEqual(await sourceBatch(root, { sources: names }, needle), expected)
    assert.deepEqual(reads.opened.splice(0).sort(), [...names].sort())
    assert.equal(reads.active(), 0)
  }
  assert.ok(reads.peak() <= windowSize)
})
