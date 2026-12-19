import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'

import { verifyDelivery } from '../../scripts/observatory/missions/delivery.js'

const sha = (data: string) => createHash('sha256').update(data, 'utf8').digest('hex')
const identity = {
  revision: 'rev-1',
  index: 'index-7',
  configuration: 'cfg-a',
  authorization: 'auth-read',
}
const excerpts = { a: 'synthetic rule A', b: 'regra sintética B', c: 'synthetic rule C' }

function receiptOf(ids: (keyof typeof excerpts)[]) {
  const items = ids.map((id) => ({
    id,
    sha256: sha(excerpts[id]),
    bytes: Buffer.byteLength(excerpts[id]),
  }))
  return { ...identity, items }
}

function viewOf(ids: (keyof typeof excerpts)[]) {
  return { ...identity, items: ids.map((id) => ({ id, content: excerpts[id] })) }
}

function failure(result: ReturnType<typeof verifyDelivery>) {
  return result.status === 'blocked' ? result.failure : null
}

test('verifies a receipt against the bytes the receiver saw', () => {
  const result = verifyDelivery(receiptOf(['a', 'b']), viewOf(['a', 'b']))
  const bytes = Buffer.byteLength(excerpts.a) + Buffer.byteLength(excerpts.b)
  assert.deepEqual(result, { status: 'verified', qaFault: false, items: 2, bytes })
})

test('hashes byte content exactly as received', () => {
  const received = { ...identity, items: [{ id: 'b', content: Buffer.from(excerpts.b, 'utf8') }] }
  assert.equal(verifyDelivery(receiptOf(['b']), received).status, 'verified')
  const latin = { ...identity, items: [{ id: 'b', content: Buffer.from(excerpts.b, 'latin1') }] }
  assert.deepEqual(failure(verifyDelivery(receiptOf(['b']), latin)), {
    code: 'content-mismatch',
    id: 'b',
    field: 'sha256',
  })
})

test('blocks a missing receipt without blaming the QA', () => {
  for (const receipt of [undefined, null]) {
    const result = verifyDelivery(receipt, viewOf(['a']))
    assert.deepEqual(result, {
      status: 'blocked',
      qaFault: false,
      failure: { code: 'missing-receipt', id: null, field: null },
    })
  }
})

test('blocks a mismatch in revision, index, configuration or authorization', () => {
  for (const field of ['revision', 'index', 'configuration', 'authorization'] as const) {
    const received = { ...viewOf(['a']), [field]: 'other' }
    assert.deepEqual(failure(verifyDelivery(receiptOf(['a']), received)), {
      code: 'identity-mismatch',
      id: null,
      field,
    })
  }
})

test('blocks a missing, extra, reordered or swapped excerpt', () => {
  const swapped = viewOf(['a', 'b'])
  swapped.items[1] = { id: 'b', content: excerpts.c }
  const cases: [unknown, string, string][] = [
    [viewOf(['a']), 'missing-item', 'b'],
    [viewOf(['c', 'a', 'b']), 'unexpected-item', 'c'],
    [viewOf(['a', 'b', 'c']), 'unexpected-item', 'c'],
    [viewOf(['b', 'a']), 'order-mismatch', 'a'],
    [swapped, 'content-mismatch', 'b'],
  ]
  for (const [received, code, id] of cases) {
    const found = failure(verifyDelivery(receiptOf(['a', 'b']), received))
    assert.deepEqual([found?.code, found?.id], [code, id])
  }
})

test('blocks a declared length that differs from the bytes seen', () => {
  const receipt = receiptOf(['a'])
  const items = receipt.items.map((item) => ({ ...item, bytes: item.bytes + 1 }))
  const lying = { ...receipt, items }
  assert.equal(failure(verifyDelivery(lying, viewOf(['a'])))?.code, 'content-mismatch')
})

test('enforces at most three excerpts and 2400 bytes in total', () => {
  const four = { ...identity, items: ['a', 'b', 'c', 'd'].map((id) => ({ id, content: id })) }
  const declaredFour = {
    ...identity,
    items: ['a', 'b', 'c', 'd'].map((id) => ({ id, sha256: sha(id), bytes: 1 })),
  }
  assert.deepEqual(failure(verifyDelivery(declaredFour, four)), {
    code: 'limit-exceeded',
    id: null,
    field: 'receipt.items',
  })
  const exact = 'x'.repeat(2400)
  const fits = { ...identity, items: [{ id: 'big', sha256: sha(exact), bytes: 2400 }] }
  const seenExact = { ...identity, items: [{ id: 'big', content: exact }] }
  assert.equal(verifyDelivery(fits, seenExact).status, 'verified')
  const over = exact + 'é'
  const declaredOver = { ...identity, items: [{ id: 'big', sha256: sha(over), bytes: 2400 }] }
  const seenOver = { ...identity, items: [{ id: 'big', content: over }] }
  assert.deepEqual(failure(verifyDelivery(declaredOver, seenOver)), {
    code: 'limit-exceeded',
    id: null,
    field: 'received.bytes',
  })
})

test('requires unique ids in the receipt and in the received view', () => {
  const doubled = receiptOf(['a', 'a'])
  assert.deepEqual(failure(verifyDelivery(doubled, viewOf(['a']))), {
    code: 'duplicate-id',
    id: 'a',
    field: 'receipt',
  })
  assert.deepEqual(failure(verifyDelivery(receiptOf(['a']), viewOf(['a', 'a']))), {
    code: 'duplicate-id',
    id: 'a',
    field: 'received',
  })
})

test('blocks redelivery of an id or of the same bytes when resuming', () => {
  const previous = receiptOf(['a'])
  assert.equal(verifyDelivery(receiptOf(['b']), viewOf(['b']), previous).status, 'verified')
  assert.deepEqual(failure(verifyDelivery(receiptOf(['a', 'b']), viewOf(['a', 'b']), previous)), {
    code: 'duplicate-on-resume',
    id: 'a',
    field: 'receipt',
  })
  const renamed = { ...identity, items: [{ id: 'a2', sha256: sha(excerpts.a), bytes: 16 }] }
  const seenRenamed = { ...identity, items: [{ id: 'a2', content: excerpts.a }] }
  assert.equal(failure(verifyDelivery(renamed, seenRenamed, previous))?.code, 'duplicate-on-resume')
})

test('rejects malformed receipts, received views and resume receipts', () => {
  const valid = receiptOf(['a'])
  const receipts: unknown[] = [
    'receipt',
    [],
    { ...valid, extra: 1 },
    { ...valid, revision: '' },
    { ...valid, items: 'a' },
    { ...valid, items: [{ id: 'a', sha256: 'ABC', bytes: 1 }] },
    { ...valid, items: [{ id: 'a b', sha256: sha('x'), bytes: 1 }] },
    { ...valid, items: [{ id: 'a', sha256: sha('x'), bytes: -1 }] },
  ]
  for (const receipt of receipts)
    assert.equal(failure(verifyDelivery(receipt, viewOf(['a'])))?.code, 'invalid-receipt')
  const views: unknown[] = [
    undefined,
    { ...viewOf(['a']), items: [{ id: 'a', content: 1 }] },
    { ...viewOf(['a']), items: [{ id: 'a', content: 'x', sha256: sha('x') }] },
  ]
  for (const view of views)
    assert.equal(failure(verifyDelivery(valid, view))?.code, 'invalid-received')
  assert.deepEqual(failure(verifyDelivery(valid, viewOf(['a']), { items: [] })), {
    code: 'invalid-receipt',
    id: null,
    field: 'resumedFrom',
  })
})

test('blocks duplicated bytes even when the second id differs', () => {
  const source = receiptOf(['a', 'a'])
  const items = source.items.map((item, i) => ({ ...item, id: 'item' + i }))
  assert.equal(
    failure(verifyDelivery({ ...source, items }, viewOf(['a', 'b'])))?.code,
    'duplicate-content',
  )
})

test('an invalid previous receipt cannot authorize a resume', () => {
  assert.equal(
    failure(verifyDelivery(receiptOf(['b']), viewOf(['b']), receiptOf(['a', 'a'])))?.code,
    'duplicate-id',
  )
})
