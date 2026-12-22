import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readdir, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { inspect } from 'node:util'

import type { MissionSources } from '../../src/context/evidence-types.js'
import { scopedPath } from '../../src/context/safety.js'
import { sourceBatch } from '../../src/context/source-batch.js'

const sizeLimit = 256 * 1024
const needle = { terms: ['needle'] }
const absent = { complete: true, files: [], gaps: [] }

async function workspace(t: TestContext, files: Record<string, string | Uint8Array>) {
  const folder = await mkdtemp(join(tmpdir(), 'qa-source-batch-'))
  t.after(() => rm(folder, { recursive: true, force: true }))
  const root = join(folder, 'workspace')
  await mkdir(root)
  for (const [relative, content] of Object.entries(files)) {
    const file = join(root, relative)
    await mkdir(dirname(file), { recursive: true })
    await writeFile(file, content)
  }
  return root
}

async function snapshot(root: string) {
  const entries = (await readdir(root, { recursive: true })).sort()
  return Promise.all(
    entries.map(async (entry) => {
      const file = join(root, entry)
      return [entry, (await stat(file)).isFile() ? await readFile(file, 'base64') : null]
    }),
  )
}

/** A matching first line followed by short filler lines, with an exact size in bytes. */
function sized(bytes: number) {
  const head = 'needle\n'
  return head + 'abc def\n'.repeat(Math.ceil(bytes / 8)).slice(0, bytes - head.length)
}

function sourceHits(path: string, ...hits: [number, string][]) {
  return { path, kind: 'source', hits: hits.map(([line, text]) => ({ line, text })) }
}

test('returns document, source and test hits in declared order without changing anything', async (t) => {
  const root = await workspace(t, {
    'docs/rules.md': '# Rules\nThe lateFee is 2 percent.\n',
    'docs/cases.test.md': 'lateFee case\n',
    'src/fee.ts': 'export const base = 1\nexport const lateFee = base * 2\n',
    'tests/fee.ts': 'import value\n\ncheck(lateFee, rounding)\n',
  })
  const mission: MissionSources = {
    documents: ['docs/rules.md', 'docs/cases.test.md'],
    sources: ['tests/fee.ts', 'src/fee.ts'],
  }
  const input = { terms: ['lateFee', 'rounding'] }
  const before = {
    mission: structuredClone(mission),
    input: structuredClone(input),
    tree: await snapshot(root),
  }

  const result = await sourceBatch(root, mission, input)

  assert.deepEqual(result, {
    complete: true,
    files: [
      {
        path: 'docs/rules.md',
        kind: 'document',
        hits: [{ line: 2, text: 'The lateFee is 2 percent.' }],
      },
      { path: 'docs/cases.test.md', kind: 'test', hits: [{ line: 1, text: 'lateFee case' }] },
      { path: 'tests/fee.ts', kind: 'test', hits: [{ line: 3, text: 'check(lateFee, rounding)' }] },
      sourceHits('src/fee.ts', [2, 'export const lateFee = base * 2']),
    ],
    gaps: [],
  })
  assert.deepEqual({ mission, input, tree: await snapshot(root) }, before)
})

test('reports a conclusive absence and never returns an undeclared file', async (t) => {
  const root = await workspace(t, {
    'src/declared.ts': 'nothing to see\n',
    'src/undeclared.ts': 'needle\n',
  })

  assert.deepEqual(await sourceBatch(root, { sources: ['src/declared.ts'] }, needle), absent)
})

test('matches exact case-sensitive substrings rather than regular expressions', async (t) => {
  const root = await workspace(t, {
    'src/a.ts': 'LateFee\nlatefee\nxlateFeey\naXb\na.b\ntotal(x)*\n123\n',
  })
  const terms = ['lateFee', 'a.b', '(x)*', '[0-9]+', '^123$']

  assert.deepEqual(await sourceBatch(root, { sources: ['src/a.ts'] }, { terms }), {
    complete: true,
    files: [sourceHits('src/a.ts', [3, 'xlateFeey'], [5, 'a.b'], [6, 'total(x)*'])],
    gaps: [],
  })
})

test('normalizes CRLF and CR and returns one hit for a line matching several terms', async (t) => {
  const root = await workspace(t, { 'src/a.ts': 'one\r\nneedle two\rneedle three\r\nfour\r\n' })

  assert.deepEqual(
    await sourceBatch(root, { sources: ['src/a.ts'] }, { terms: ['needle', 'two', 'three'] }),
    {
      complete: true,
      files: [sourceHits('src/a.ts', [2, 'needle two'], [3, 'needle three'])],
      gaps: [],
    },
  )
})

test('normalizes and deduplicates candidates, keeping the first declaration', async (t) => {
  const root = await workspace(t, { 'src/a.ts': 'needle\n' })
  const mission = { documents: ['src\\a.ts', 'src/a.ts'], sources: ['src/a.ts'] }

  assert.deepEqual(await sourceBatch(root, mission, needle), {
    complete: true,
    files: [{ path: 'src/a.ts', kind: 'document', hits: [{ line: 1, text: 'needle' }] }],
    gaps: [],
  })
})

async function assertInvalidInput(input: unknown, secret?: string) {
  const root = join(tmpdir(), 'qa-source-batch-never-created')
  await assert.rejects(sourceBatch(root, { sources: ['src/a.ts'] }, input), (error) => {
    assert.ok(error instanceof Error)
    assert.equal(error.message, 'invalid-source-batch')
    if (secret) assert.ok(!inspect(error, { depth: 5 }).includes(secret))
    return true
  })
}

test('rejects an input that is not a record with exactly the terms key', async () => {
  const inputs: unknown[] = [
    undefined,
    null,
    'needle',
    1,
    ['needle'],
    {},
    { term: ['needle'] },
    { terms: ['needle'], extra: true },
    { terms: 'needle' },
    { terms: null },
  ]
  for (const input of inputs) await assertInvalidInput(input)
})

test('rejects invalid term lists and terms', async () => {
  const lists: unknown[][] = [
    [],
    Array.from({ length: 17 }, (_, index) => `term-${index}`),
    ['needle', 'needle'],
    [1],
    [null],
    ['needle', ''],
    [' needle'],
    ['needle '],
    ['x'.repeat(101)],
    ['a\tb'],
    ['a\nb'],
    ['a\rb'],
    ['a\u0000b'],
    ['a\u007fb'],
    ['a\u2028b'],
    ['a\u2029b'],
    ['a\u202eb'],
  ]
  for (const terms of lists) await assertInvalidInput({ terms })
})

test('rejects credential-like terms without echoing them', async () => {
  const secret = 'fake' + 'credential1234'
  const terms = [
    'bearer ' + secret,
    'password=' + secret,
    'gh' + 'p_' + secret,
    'https://user:' + secret + '@example.invalid',
  ]
  for (const term of terms) await assertInvalidInput({ terms: ['needle', term] }, secret)
})

test('accepts sixteen terms and a term of one hundred characters', async (t) => {
  const long = 'x '.repeat(49) + 'yz'
  const root = await workspace(t, { 'src/a.ts': `term-15\n${long}\n` })
  const terms = [long, ...Array.from({ length: 15 }, (_, index) => `term-${index + 1}`)]

  assert.equal(long.length, 100)
  assert.deepEqual(await sourceBatch(root, { sources: ['src/a.ts'] }, { terms }), {
    complete: true,
    files: [sourceHits('src/a.ts', [1, 'term-15'], [2, long])],
    gaps: [],
  })
})

test('rejects traversal, absolute, private, .qa and non-string paths', async (t) => {
  const root = await workspace(t, {
    'src/good.ts': 'needle\n',
    '../outside.ts': 'needle\n',
    '.env': 'needle\n',
    'config/secrets.json': 'needle\n',
    '.qa/notes.md': 'needle\n',
    'src/.QA/notes.md': 'needle\n',
  })
  const invalid: unknown[] = [
    '../outside.ts',
    'src/../../outside.ts',
    join(root, 'src', 'good.ts'),
    '.env',
    'config/secrets.json',
    '.qa/notes.md',
    'src/.QA/notes.md',
    '',
    42,
    null,
  ]

  for (const candidate of invalid) {
    assert.deepEqual(
      await sourceBatch(root, { sources: [candidate, 'src/good.ts'] }, needle),
      {
        complete: false,
        files: [sourceHits('src/good.ts', [1, 'needle'])],
        gaps: ['source-path-invalid'],
      },
      inspect(candidate),
    )
  }
  const onlyInvalid = await sourceBatch(root, { documents: ['.qa/notes.md'] }, needle)
  assert.deepEqual(onlyInvalid.files, [])
  assert.deepEqual([...onlyInvalid.gaps].sort(), ['no-sources', 'source-path-invalid'])
})

test('skips missing, oversized, binary and non-UTF-8 files and continues', async (t) => {
  const root = await workspace(t, {
    'src/oversized.ts': sized(sizeLimit + 1),
    'src/binary.ts': 'needle\n\u0000',
    'src/latin.ts': Buffer.concat([Buffer.from('needle\n'), Buffer.from([0xff, 0xfe])]),
    'src/folder/inner.ts': 'needle\n',
    'src/good.ts': 'needle\n',
  })
  const unavailable = ['missing', 'oversized', 'binary', 'latin'].map((name) => `src/${name}.ts`)

  for (const candidate of [...unavailable, 'src/folder']) {
    assert.deepEqual(
      await sourceBatch(root, { sources: [candidate, 'src/good.ts'] }, needle),
      {
        complete: false,
        files: [sourceHits('src/good.ts', [1, 'needle'])],
        gaps: ['source-unavailable'],
      },
      candidate,
    )
  }
  const all = await sourceBatch(root, { sources: unavailable }, needle)
  assert.deepEqual(all, { complete: false, files: [], gaps: ['source-unavailable'] })
})

test('reads a file of exactly 256 KiB', async (t) => {
  const root = await workspace(t, { 'src/limit.ts': sized(sizeLimit) })

  assert.equal((await stat(join(root, 'src/limit.ts'))).size, sizeLimit)
  assert.deepEqual(await sourceBatch(root, { sources: ['src/limit.ts'] }, needle), {
    complete: true,
    files: [sourceHits('src/limit.ts', [1, 'needle'])],
    gaps: [],
  })
})

test('does not follow a linked directory', async (t) => {
  const root = await workspace(t, { '../outside/a.ts': 'needle\n', 'src/good.ts': 'needle\n' })
  await symlink(join(root, '..', 'outside'), join(root, 'linked'), 'junction')

  assert.deepEqual(await sourceBatch(root, { sources: ['linked/a.ts', 'src/good.ts'] }, needle), {
    complete: false,
    files: [sourceHits('src/good.ts', [1, 'needle'])],
    gaps: ['source-unavailable'],
  })
})

test('rejects a link at the final path component before opening it', async (t) => {
  const root = await workspace(t, { 'src/good.ts': 'needle\n' })
  const link = join(root, 'src', 'link.ts')
  try {
    await symlink(join(root, 'src', 'good.ts'), link, 'file')
  } catch (error) {
    if (
      process.platform !== 'win32' ||
      !(error instanceof Error && 'code' in error && error.code === 'EPERM')
    )
      throw error
    // An unprivileged Windows account can create a junction at the same final component.
    await mkdir(join(root, 'target'))
    await symlink(join(root, 'target'), link, 'junction')
  }

  await assert.rejects(scopedPath(root, 'src/link.ts'), /symbolic-link/)
  assert.deepEqual(await sourceBatch(root, { sources: ['src/link.ts', 'src/good.ts'] }, needle), {
    complete: false,
    files: [sourceHits('src/good.ts', [1, 'needle'])],
    gaps: ['source-unavailable'],
  })
})

test('escaped quotes cannot expose a suffix and removed controls cannot create a hit', async (t) => {
  const root = await workspace(t, {
    'src/a.json': '{"password":"a\\"suffix", "campo":1}\nsaldo\fFinal\nsaldoFinal',
  })
  const result = await sourceBatch(
    root,
    { sources: ['src/a.json'] },
    { terms: ['campo', 'saldoFinal', 'suffix'] },
  )
  assert.deepEqual(result, {
    complete: false,
    files: [sourceHits('src/a.json', [3, 'saldoFinal'])],
    gaps: ['source-redacted'],
  })
})

test('redacts before searching and never matches the hidden value or the marker', async (t) => {
  const value = 'fake' + '-value-123'
  const root = await workspace(t, { 'src/a.ts': `const password = "${value}" // needle\n` })
  const mission = { sources: ['src/a.ts'] }

  assert.deepEqual(await sourceBatch(root, mission, needle), {
    complete: false,
    files: [],
    gaps: ['source-redacted'],
  })
  for (const term of [value, 'REDACTED', 'ACT', '[REDACTED]']) {
    assert.deepEqual(
      await sourceBatch(root, mission, { terms: [term] }),
      { complete: false, files: [], gaps: ['source-redacted'] },
      term,
    )
  }
})

test('reports a marker already present and keeps line numbers across a key block', async (t) => {
  const key = ['-----BEGIN ' + 'PRIVATE KEY-----', 'fakebody', '-----END ' + 'PRIVATE KEY-----']
  const root = await workspace(t, {
    'src/marked.ts': 'needle [REDACTED]\n',
    'src/block.ts': [...key, 'needle', ''].join('\n'),
  })

  assert.deepEqual(await sourceBatch(root, { sources: ['src/marked.ts'] }, needle), {
    complete: false,
    files: [sourceHits('src/marked.ts', [1, 'needle [REDACTED]'])],
    gaps: ['source-redacted'],
  })
  assert.deepEqual(await sourceBatch(root, { sources: ['src/block.ts'] }, needle), {
    complete: false,
    files: [sourceHits('src/block.ts', [4, 'needle'])],
    gaps: ['source-redacted'],
  })
})

test('omits every hit of a file whose line count changes under redaction', async (t) => {
  const root = await workspace(t, {
    'src/merged.ts': `needle\n${'bear' + 'er'}\nabcdef\nneedle\n`,
    'src/good.ts': 'needle\n',
  })

  const result = await sourceBatch(root, { sources: ['src/merged.ts', 'src/good.ts'] }, needle)

  assert.equal(result.complete, false)
  assert.deepEqual(result.files, [sourceHits('src/good.ts', [1, 'needle'])])
  assert.deepEqual([...result.gaps].sort(), ['source-lines-changed', 'source-redacted'])
})

test('returns a matching line of 360 characters and omits one of 361', async (t) => {
  const exact = 'needle' + '.'.repeat(354)
  const root = await workspace(t, {
    'src/exact.ts': `${exact}\n${'y '.repeat(500)}\n`,
    'src/long.ts': `${exact}.\nneedle\n`,
  })

  assert.deepEqual(await sourceBatch(root, { sources: ['src/exact.ts'] }, needle), {
    complete: true,
    files: [sourceHits('src/exact.ts', [1, exact])],
    gaps: [],
  })
  assert.deepEqual(await sourceBatch(root, { sources: ['src/long.ts'] }, needle), {
    complete: false,
    files: [sourceHits('src/long.ts', [2, 'needle'])],
    gaps: ['line-too-long'],
  })
})

test('reads at most 80 unique files', async (t) => {
  const names = Array.from({ length: 80 }, (_, index) => `src/f${index}.ts`)
  const root = await workspace(t, Object.fromEntries(names.map((name) => [name, 'needle\n'])))
  const expected = names.map((name) => sourceHits(name, [1, 'needle']))

  assert.deepEqual(await sourceBatch(root, { sources: [...names, ...names] }, needle), {
    complete: true,
    files: expected,
    gaps: [],
  })
  // The excess file does not exist, so reading it would add 'source-unavailable'.
  assert.deepEqual(await sourceBatch(root, { sources: [...names, 'src/excess.ts'] }, needle), {
    complete: false,
    files: expected,
    gaps: ['source-limit'],
  })
})

test('stops after 200 hits', async (t) => {
  const root = await workspace(t, {
    'src/exact.ts': 'needle\n'.repeat(200),
    'src/over.ts': 'needle\n'.repeat(201),
    'src/next.ts': 'needle\n',
  })
  const hits = Array.from({ length: 200 }, (_, index): [number, string] => [index + 1, 'needle'])

  assert.deepEqual(await sourceBatch(root, { sources: ['src/exact.ts'] }, needle), {
    complete: true,
    files: [sourceHits('src/exact.ts', ...hits)],
    gaps: [],
  })
  for (const sources of [['src/over.ts'], ['src/exact.ts', 'src/next.ts']]) {
    assert.deepEqual(await sourceBatch(root, { sources }, needle), {
      complete: false,
      files: [sourceHits(sources[0] ?? '', ...hits)],
      gaps: ['hit-limit'],
    })
  }
})

test('keeps the serialized response within 24000 characters', async (t) => {
  const line = 'needle ' + '"\\'.repeat(170)
  const root = await workspace(t, {
    'src/big.ts': `${line}\n`.repeat(100),
    'src/next.ts': 'needle\n',
  })

  const result = await sourceBatch(root, { sources: ['src/big.ts', 'src/next.ts'] }, needle)
  const size = JSON.stringify(result).length
  const count = result.files[0]?.hits.length ?? 0

  assert.ok(size <= 24000)
  // Less than two serialized hits of slack shows that the hits that fit were kept.
  assert.ok(size > 24000 - 2 * JSON.stringify({ line: 100, text: line }).length)
  assert.deepEqual(result, {
    complete: false,
    files: [
      sourceHits(
        'src/big.ts',
        ...Array.from({ length: count }, (_, index): [number, string] => [index + 1, line]),
      ),
    ],
    gaps: ['response-limit'],
  })
})

test('reports a mission without sources', async (t) => {
  const root = await workspace(t, { 'src/a.ts': 'needle\n' })
  const missions: MissionSources[] = [{}, { documents: [], sources: [] }]

  for (const mission of missions) {
    assert.deepEqual(await sourceBatch(root, mission, needle), {
      complete: false,
      files: [],
      gaps: ['no-sources'],
    })
  }
})

test('reports a present list that is not an array', async (t) => {
  const root = await workspace(t, { 'src/a.ts': 'needle\n' })
  for (const value of ['src/a.ts', null, 1, {}]) {
    const mixed: MissionSources = { sources: ['src/a.ts'] }
    Reflect.set(mixed, 'documents', value)
    assert.deepEqual(
      await sourceBatch(root, mixed, needle),
      {
        complete: false,
        files: [sourceHits('src/a.ts', [1, 'needle'])],
        gaps: ['source-list-invalid'],
      },
      inspect(value),
    )

    const alone: MissionSources = {}
    Reflect.set(alone, 'sources', value)
    const result = await sourceBatch(root, alone, needle)
    assert.deepEqual(result.files, [])
    assert.deepEqual([...result.gaps].sort(), ['no-sources', 'source-list-invalid'])
  }
})
