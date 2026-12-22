import assert from 'node:assert/strict'
import { copyFile, cp, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'

import { main } from '../../src/cli.js'
import { digest } from '../../src/core/shared/hash.js'
import { field, record } from '../support/fixtures.js'

const archive = fileURLToPath(new URL('../fixtures/compatibility/v1/', import.meta.url))

function list(value: unknown): unknown[] {
  assert.ok(Array.isArray(value), 'Expected a list')
  return value
}

/** Copy the archived session and replace the result of E1, resealing it in the copied state. */
async function sessionWith(t: TestContext, observations: unknown[]) {
  const root = await mkdtemp(join(await realpath(tmpdir()), 'qa delta '))
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 3 }))
  const dir = join(root, '.qa')
  await mkdir(dir)
  await copyFile(join(archive, 'mission.json'), join(root, 'mission.json'))
  for (const file of ['state.json', 'report.json', 'E1']) {
    await cp(join(archive, file), join(dir, file), { recursive: true })
  }

  const result = { status: 'passed', observations }
  const bytes = JSON.stringify(result)
  const resultFile = join(dir, 'E1', 'result.json')
  await writeFile(resultFile, bytes)
  const stateFile = join(dir, 'state.json')
  const state = record(JSON.parse(await readFile(stateFile, 'utf8')))
  const [run, ...others] = list(state.runs)
  const runs = [{ ...record(run), resultHash: digest(bytes) }, ...others]
  await writeFile(stateFile, JSON.stringify({ ...state, runs }))

  return { root, dir, resultFile, result }
}

function observation(step: number, value: unknown) {
  return { step, action: 'text', saveAs: 'order', value }
}

/** Change order is not part of the contract, so compare changes sorted by path. */
function sortedByPath(envelope: unknown) {
  const key = (change: unknown) => JSON.stringify(field(change, 'path'))
  const changes = list(field(envelope, 'changes')).toSorted((left, right) =>
    key(left).localeCompare(key(right), 'en'),
  )
  return { ...record(envelope), changes }
}

const draft = {
  status: 'draft',
  total: 10,
  note: 'call first',
  owner: { name: 'Ana', tags: ['new', 'web'] },
  coupon: 'SAVE',
}

const paid = {
  status: 'paid',
  total: 10,
  note: null,
  owner: { name: 'Bia', tags: ['new', 'store'] },
  receipt: 'R-1',
  voidedAt: null,
}

test('a delta lists exact changes, additions, removals and nulls in both directions', async (t) => {
  const { root } = await sessionWith(t, [observation(1, draft), observation(3, paid)])

  assert.deepEqual(sortedByPath(await main(root, ['evidence', 'E1', 'delta:1:3'])), {
    id: 'E1',
    from: 1,
    to: 3,
    changes: [
      { path: ['coupon'], before: 'SAVE' },
      { path: ['note'], before: 'call first', after: null },
      { path: ['owner', 'name'], before: 'Ana', after: 'Bia' },
      { path: ['owner', 'tags', 1], before: 'web', after: 'store' },
      { path: ['receipt'], after: 'R-1' },
      { path: ['status'], before: 'draft', after: 'paid' },
      { path: ['voidedAt'], after: null },
    ],
  })
  assert.deepEqual(sortedByPath(await main(root, ['evidence', 'E1', 'delta:3:1'])), {
    id: 'E1',
    from: 3,
    to: 1,
    changes: [
      { path: ['coupon'], after: 'SAVE' },
      { path: ['note'], before: null, after: 'call first' },
      { path: ['owner', 'name'], before: 'Bia', after: 'Ana' },
      { path: ['owner', 'tags', 1], before: 'store', after: 'web' },
      { path: ['receipt'], before: 'R-1' },
      { path: ['status'], before: 'paid', after: 'draft' },
      { path: ['voidedAt'], before: null },
    ],
  })
})

test('equal observed values produce an empty list of changes', async (t) => {
  const { root } = await sessionWith(t, [observation(1, draft), observation(3, draft)])

  assert.deepEqual(await main(root, ['evidence', 'E1', 'delta:1:3']), {
    id: 'E1',
    from: 1,
    to: 3,
    changes: [],
  })
})

test('requesting a delta leaves plain evidence access and the sealed bytes untouched', async (t) => {
  const { root, dir, resultFile, result } = await sessionWith(t, [
    observation(1, draft),
    observation(3, paid),
  ])
  const bytes = await readFile(resultFile)
  const plan: unknown = JSON.parse(await readFile(join(dir, 'E1', 'plan.json'), 'utf8'))

  const assertPlainEvidence = async () => {
    assert.deepEqual(await main(root, ['evidence', 'E1']), result)
    assert.deepEqual(await main(root, ['evidence', 'E1', '1']), result.observations[0])
    assert.deepEqual(await main(root, ['evidence', 'E1', '3']), result.observations[1])
    assert.deepEqual(await main(root, ['evidence', 'E1', 'plan']), plan)
  }

  await assertPlainEvidence()
  await main(root, ['evidence', 'E1', 'delta:1:3'])
  await assertPlainEvidence()
  assert.deepEqual(await readFile(resultFile), bytes)
})

test('long values are whole and more than 200 changes collapse to the root', async (t) => {
  const long = 'x'.repeat(20_000)
  const numbered = (offset: number) =>
    Object.fromEntries(Array.from({ length: 201 }, (_, index) => ['key' + index, index + offset]))
  const before = { ...numbered(0), text: long }
  const after = { ...numbered(1), text: long + 'y' }
  const { root } = await sessionWith(t, [
    observation(1, before),
    observation(3, after),
    observation(4, long),
    observation(5, long + 'y'),
  ])

  assert.deepEqual(await main(root, ['evidence', 'E1', 'delta:1:3']), {
    id: 'E1',
    from: 1,
    to: 3,
    changes: [{ path: [], before, after }],
  })
  assert.deepEqual(await main(root, ['evidence', 'E1', 'delta:4:5']), {
    id: 'E1',
    from: 4,
    to: 5,
    changes: [{ path: [], before: long, after: long + 'y' }],
  })
})

test('invalid delta requests fail instead of returning the full evidence', async (t) => {
  const { root } = await sessionWith(t, [
    observation(1, draft),
    observation(3, paid),
    { step: 4, action: 'click' },
    observation(5, draft),
    observation(5, paid),
  ])
  const malformed = [
    'delta',
    'delta:',
    'delta:1',
    'delta:a:b',
    'delta:-1:3',
    'delta:0:3',
    'delta:01:3',
    'delta:1:9007199254740993',
    'delta:1:1',
    'delta:1:3:5',
  ]
  const rejected = (detail: string, message: RegExp) =>
    assert.rejects(main(root, ['evidence', 'E1', detail]), message, detail)

  for (const detail of malformed) await rejected(detail, /Expected delta:FROM:TO/)
  await rejected('delta:1:2', /Observation not found: 2/)
  await rejected('delta:2:3', /Observation not found: 2/)
  await rejected('delta:1:5', /Ambiguous observation: 5/)
  await rejected('delta:1:4', /Observation without value: 4/)
  await rejected('delta:4:1', /Observation without value: 4/)
})

test('a delta keeps ID validation and hash verification', async (t) => {
  const { root, resultFile } = await sessionWith(t, [observation(1, draft), observation(3, paid)])
  await assert.rejects(main(root, ['evidence', 'E9', 'delta:1:3']), /ID desconhecido/)

  await writeFile(resultFile, (await readFile(resultFile, 'utf8')) + ' ')
  await assert.rejects(main(root, ['evidence', 'E1', 'delta:1:3']), /Evidência alterada: E1/)
})
