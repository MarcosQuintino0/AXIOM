import assert from 'node:assert/strict'
import test from 'node:test'
import { crc32, deflateSync } from 'node:zlib'

import { createNetworkControls } from '../../src/tools/network-controls.js'
import {
  decodeScreenshot,
  maxScreenshotPixels,
  pixelDiff,
  type Screenshot,
} from '../../src/tools/visual-diff.js'

function screenshot(width: number, height: number, channels: 3 | 4): Screenshot {
  return { width, height, channels, pixels: Buffer.alloc(width * height * channels) }
}

test('compares channels strictly above the tolerance and treats RGB as fully opaque', () => {
  const first = screenshot(2, 1, 3)
  const second = screenshot(2, 1, 4)
  second.pixels.set([1, 2, 3, 255, 0, 0, 3, 251])
  const compared = pixelDiff(first, second, { channelTolerance: 3, details: true, image: true })
  assert.deepEqual(compared.metrics, {
    area: { x: 0, y: 0, width: 2, height: 1 },
    changedPixels: 1,
    pixelRatio: 0.5,
    meanAbsoluteChannelDelta: 13 / 8,
    bounds: { x: 1, y: 0, width: 1, height: 1 },
    regions: [{ x: 0, y: 0, width: 2, height: 1, changedPixels: 1, pixelRatio: 0.5 }],
  })
  assert.ok(compared.png)
  assert.deepEqual(decodeScreenshot(compared.png).pixels, Buffer.from([161, 161, 161, 209, 13, 91]))
  const unchanged = pixelDiff(first, second, { channelTolerance: 4, details: true, image: true })
  assert.equal(unchanged.png, undefined)
  assert.equal(unchanged.metrics.bounds, null)
  assert.deepEqual(unchanged.metrics.regions, [])
  assert.equal(unchanged.metrics.meanAbsoluteChannelDelta, 13 / 8)
})

test('ranks changed tiles by pixel count and reports absolute coordinates in a clipped region', () => {
  const first = screenshot(70, 69, 3)
  const second = screenshot(70, 69, 3)
  const region = { x: 4, y: 2, width: 66, height: 65 }
  for (const [x, y] of [
    [0, 0],
    [4, 2],
    [68, 66],
    [69, 66],
  ] as const) {
    second.pixels[(y * 70 + x) * 3] = 255
  }
  const { metrics } = pixelDiff(first, second, { region, details: true })
  assert.equal(metrics.changedPixels, 3)
  assert.deepEqual(metrics.bounds, region)
  assert.deepEqual(metrics.regions, [
    { x: 68, y: 66, width: 2, height: 1, changedPixels: 2, pixelRatio: 1 },
    { x: 4, y: 2, width: 64, height: 64, changedPixels: 1, pixelRatio: 1 / 4096 },
  ])
  assert.throws(() => pixelDiff(first, second, { region: { ...region, width: 67 } }), /Região fora/)
  assert.throws(() => pixelDiff(first, screenshot(1, 1, 3)), /dimensões diferentes/)
})

test('keeps the first twelve equally ranked changed tiles and omits optional data by default', () => {
  const width = 64 * 13
  const first = screenshot(width, 1, 3)
  const second = screenshot(width, 1, 3)
  for (let index = 0; index < 13; index++) second.pixels[index * 64 * 3] = 1
  const { metrics } = pixelDiff(first, second, { details: true })
  assert.equal(metrics.changedPixels, 13)
  assert.deepEqual(
    metrics.regions?.map((tile) => tile.x),
    Array.from({ length: 12 }, (_, i) => i * 64),
  )
  const plain = pixelDiff(first, second)
  assert.ok(!Object.hasOwn(plain.metrics, 'bounds'))
  assert.ok(!Object.hasOwn(plain.metrics, 'regions'))
  assert.equal(plain.png, undefined)
})

// Build a tiny PNG stream with known filter bytes, independent of the production encoder.
function tinyScreenshot(raw: number[]): Buffer {
  function chunk(type: string, content: Buffer) {
    const bytes = Buffer.alloc(12 + content.length)
    bytes.writeUInt32BE(content.length)
    bytes.write(type, 4)
    content.copy(bytes, 8)
    bytes.writeUInt32BE(crc32(bytes.subarray(4, -4)), bytes.length - 4)
    return bytes
  }
  const header = Buffer.from([0, 0, 0, 2, 0, 0, 0, 2, 8, 2, 0, 0, 0])
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.from(raw))),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

test('decodes Chromium scanlines using all five PNG predictors including overflow and Paeth ties', () => {
  const top = [10, 15, 255, 20, 30, 250]
  const actualBottom = [12, 19, 250, 24, 42, 252]
  const predictions = [
    [0, 0, 0, 0, 0, 0],
    [0, 0, 0, 12, 19, 250],
    [10, 15, 255, 20, 30, 250],
    [5, 7, 127, 16, 24, 250],
    [10, 15, 255, 20, 30, 250],
  ]
  for (const [filter, prediction] of predictions.entries()) {
    const deltas = actualBottom.map((value, index) => value - (prediction[index] ?? 0))
    const file = tinyScreenshot([0, ...top, filter, ...deltas])
    assert.deepEqual(decodeScreenshot(file), {
      width: 2,
      height: 2,
      channels: 3,
      pixels: Buffer.from([...top, ...actualBottom]),
    })
  }
})

test('distinguishes malformed headers, incomplete streams and unsupported image filters', () => {
  const image = tinyScreenshot([6, ...Array<number>(13).fill(0)])
  assert.throws(() => decodeScreenshot(Buffer.alloc(0)), /inválida/)
  assert.throws(() => decodeScreenshot(image), /Filtro/)
  assert.throws(() => decodeScreenshot(image.subarray(0, -1)), /incompleta/)
  assert.throws(() => decodeScreenshot(tinyScreenshot([0, 1, 2])), /Linhas/)
  image.writeUInt32BE(maxScreenshotPixels + 1, 16)
  assert.throws(() => decodeScreenshot(image), /limite/)
})

test('rejects invalid network rules before registration and preserves the original one-shot rule', async () => {
  const logs: string[] = []
  const controls = createNetworkControls({
    resolveUrl: (input) => new URL(String(input), 'http://localhost/'),
    log: (kind, message) => logs.push(kind + ' ' + message),
    remaining: () => 300,
    canRedirect: () => false,
    openRequestClient: () => assert.fail('no requests in the rule validation test'),
  })
  const delay = { rule: 'sample', effect: 'delay', url: '/api?filter=test', ms: 300 }
  assert.throws(() => controls.arm(delay), /remaining budget/)
  assert.throws(() => controls.arm({ ...delay, effect: 'abort' }), /only available for delay/)
  assert.throws(() => controls.arm({ ...delay, ms: 1, url: '/api#fragment' }), /fragment/)
  assert.deepEqual(logs, [])
  controls.arm({ ...delay, ms: 299 })
  assert.throws(() => controls.arm(delay), /already defined/)
  assert.throws(() => controls.arm({ ...delay, rule: 'second', ms: 1 }), /already armed/)
  assert.throws(() => controls.release('sample'), /not holding/)
  await assert.rejects(controls.wait({ rule: 'missing' }, 100), /Unknown network rule/)
  assert.throws(() => controls.verifyCompleted(), /sample did not complete \(state: armed\)/)
  assert.deepEqual(logs, ['network-armed sample delay GET http://localhost/api'])
  controls.dispose()
})
