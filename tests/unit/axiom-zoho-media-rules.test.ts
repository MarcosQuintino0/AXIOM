import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { crc32 } from 'node:zlib'

import { Basket, imageMime } from '../../src/modules/axiom/zoho/media/image.js'
import { mediaId } from '../../src/modules/axiom/zoho/media/index.js'
import {
  checkProduct,
  checkRefs,
  checkTarget,
  defaultLimits,
  type MediaRef,
} from '../../src/modules/axiom/zoho/media/model.js'

const sha = (value: string) => createHash('sha256').update(value).digest('hex')
const docs = 'https://docs.zoho.com/api/v2/files/download'
const accelerated = 'https://download-accl.zoho.com'

function chunk(type: string, data: Buffer) {
  const named = Buffer.concat([Buffer.from(type), data])
  const frame = Buffer.alloc(8)
  frame.writeUInt32BE(data.length, 0)
  frame.writeUInt32BE(crc32(named), 4)
  return Buffer.concat([frame.subarray(0, 4), named, frame.subarray(4)])
}

function png(width = 1, height = 1, middle = [chunk('IDAT', Buffer.from('data'))]) {
  const size = Buffer.alloc(13)
  size.writeUInt32BE(width, 0)
  size.writeUInt32BE(height, 4)
  const signature = Buffer.from('89504e470d0a1a0a', 'hex')
  return Buffer.concat([signature, chunk('IHDR', size), ...middle, chunk('IEND', Buffer.alloc(0))])
}

const frame = 'ffc0000b080002000301011100'
const scan = 'ffda0008010100003f00'
const jpeg = (hex: string) => Buffer.from(`ffd8${hex}`, 'hex')

test('media identifiers come only from full images at authorized addresses', () => {
  assert.equal(mediaId(`${docs}?resourceId=abc123`), sha('abc123'))
  assert.equal(mediaId(`${docs}?event-id=abc123_99`), sha('abc123'))
  assert.equal(mediaId(`${accelerated}/webdownload?x-service=EX&event-id=abc_1_2`), sha('abc'))
  assert.equal(mediaId(`${accelerated}/download?x-service=EX&resourceId=abc`), sha('abc'))
  for (const url of [
    'not an address',
    `http://docs.zoho.com/api/v2/files/download?resourceId=a`,
    'https://user@docs.zoho.com/api/v2/files/download?resourceId=a',
    'https://:secret@docs.zoho.com/api/v2/files/download?resourceId=a',
    'https://docs.zoho.com:8443/api/v2/files/download?resourceId=a',
    'https://docs.zoho.com.example.test/api/v2/files/download?resourceId=a',
    `${docs}/other?resourceId=a`,
    `${docs}?resourceId=a&x-cli-msg=${encodeURIComponent('{"mode":"Preview"}')}`,
    `${docs}?resourceId=a&x-cli-msg=thumbnail`,
    docs,
    `${docs}?resourceId=${encodeURIComponent('../a')}`,
    `${docs}?resourceId=${'a'.repeat(9000)}`,
    `${accelerated}/webdownload?resourceId=a`,
    `${accelerated}/download?x-service=OTHER&resourceId=a`,
    `${accelerated}/upload?x-service=EX&resourceId=a`,
  ])
    assert.equal(mediaId(url), undefined, url)
})

test('products, items and references are checked before use', () => {
  const target = { workspace: 'team-one', projectNo: '12', itemNo: '34', itemId: '123456' }
  assert.doesNotThrow(() => checkTarget(target))
  assert.throws(() => checkTarget({ ...target, workspace: '../team' }))
  assert.throws(() => checkTarget({ ...target, projectNo: 'P12' }))
  assert.throws(() => checkTarget({ ...target, itemNo: '3"]' }))
  for (const itemId of ['', '1"]', 'I1', '1'.repeat(31)])
    assert.throws(() => checkTarget({ ...target, itemId }))
  assert.doesNotThrow(() => checkProduct('alpha-1'))
  for (const product of ['', '../a', 'A', 'a'.repeat(41)])
    assert.throws(() => checkProduct(product))

  const ref: MediaRef = { kind: 'inline', id: sha('a') }
  assert.doesNotThrow(() => checkRefs([ref, { ...ref, size: 1 }], defaultLimits))
  assert.throws(() => checkRefs([{ ...ref, id: 'A' }], defaultLimits))
  assert.throws(() => checkRefs([{ ...ref, size: 0 }], defaultLimits))
  assert.throws(() => checkRefs([{ ...ref, kind: 'other' as 'inline' }], defaultLimits))
  assert.throws(() => checkRefs(Array<MediaRef>(21).fill(ref), defaultLimits))
})

test('a PNG needs a sane header, intact chunks, pixels and a clean end', () => {
  assert.equal(imageMime(png()), 'image/png')
  const damaged = png()
  damaged.writeUInt8(damaged.readUInt8(45) ^ 1, 45)
  for (const [reason, body] of Object.entries({
    damaged,
    empty: png(0, 1),
    huge: png(20_000, 1),
    'too many pixels': png(16_000, 16_000),
    'without pixels': png(1, 1, []),
    truncated: png().subarray(0, -1),
    'without end': png().subarray(0, -12),
    trailing: Buffer.concat([png(), Buffer.from('<html>')]),
    'wrong first chunk': Buffer.concat([png().subarray(0, 8), chunk('IDAT', Buffer.alloc(13))]),
  }))
    assert.equal(imageMime(body), undefined, reason)
})

test('a JPEG needs a sane frame before the scan and an end marker', () => {
  assert.equal(imageMime(jpeg(`ffe00004aaaaff${frame}${scan}00ffd9`)), 'image/jpeg')
  assert.equal(imageMime(jpeg(`ffff${frame}ff${scan}00ffd9`)), 'image/jpeg')
  for (const [reason, hex] of Object.entries({
    'without end': `${frame}${scan}0000`,
    'without frame': `${scan}00ffd9`,
    'without size': `ffc0000b080000000301011100${scan}00ffd9`,
    'fill after a broken marker': `00ffff${frame}${scan}ffd9`,
    'broken marker': `00${frame}${scan}ffd9`,
    'broken length': `ffe00001${frame}${scan}ffd9`,
    'without scan': `${frame}ffd9`,
  }))
    assert.equal(imageMime(jpeg(hex)), undefined, reason)
  assert.equal(imageMime(Buffer.from('<!doctype html>')), undefined)
  assert.equal(imageMime(Buffer.alloc(0)), undefined)
})

test('a basket keeps requested images within the limits and in the requested order', () => {
  const body = png()
  const refs: MediaRef[] = [
    { kind: 'inline', id: sha('a'), size: body.length },
    { kind: 'attachment', id: sha('b') },
    { kind: 'attachment', id: sha('c'), size: body.length + 1 },
    { kind: 'attachment', id: sha('d') },
    { kind: 'inline', id: sha('b') },
  ]
  const limits = { ...defaultLimits, imageBytes: body.length, totalBytes: body.length * 2 }
  const basket = new Basket(refs, limits)
  basket.add('attachment', sha('c'), body)
  basket.add('attachment', sha('b'), Buffer.from('<html></html>'))
  basket.add('attachment', sha('unknown'), body)
  basket.add('attachment', sha('b'), png(1, 1, [chunk('IDAT', Buffer.alloc(99))]))
  assert.deepEqual(basket.list(), [])
  basket.add('attachment', sha('b'), body)
  assert.deepEqual([...basket.missing('inline')], [sha('a')])
  basket.add('inline', sha('a'), body)
  basket.add('attachment', sha('d'), body)
  assert.deepEqual(
    basket.list().map((image) => image.id),
    [sha('a'), sha('b')],
  )
})
