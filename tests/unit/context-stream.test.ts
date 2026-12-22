import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Writable } from 'node:stream'
import test, { type TestContext } from 'node:test'

import { streamContext } from '../../src/cli/context-stream.js'

const invalid = '{"error":"Invalid batch request"}'
const tooLong = '{"error":"Batch request too long"}'
const limitReached = '{"error":"Batch request limit reached"}'

function folder(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'qa-stream-unit-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return root
}

async function* chunks(...parts: (string | Uint8Array)[]) {
  for (const part of parts) yield Buffer.from(part)
}

function collector() {
  const written: Buffer[] = []
  const output = new Writable({
    write(chunk: Buffer, _encoding, done) {
      written.push(chunk)
      done()
    },
  })
  return { output, text: () => Buffer.concat(written).toString('utf8') }
}

async function run(root: string, input: AsyncIterable<Uint8Array>) {
  const { output, text } = collector()
  const ok = await streamContext(root, input, output)
  return { ok, text: text() }
}

const responses = (...lines: string[]) => lines.map((line) => line + '\n').join('')

test('empty input succeeds without output', async (t) => {
  const root = folder(t)
  assert.deepEqual(await run(root, chunks()), { ok: true, text: '' })
  assert.deepEqual(await run(root, chunks('', '')), { ok: true, text: '' })
  assert.deepEqual(readdirSync(root), [])
})

test('invalid requests get one fixed error each without echoing or touching files', async (t) => {
  const root = folder(t)
  const lines = [
    '',
    '   ',
    'private-marker',
    '{"batch":"private-marker.json"',
    '[]',
    'null',
    '"private-marker.json"',
    '{}',
    '{"batch":1}',
    '{"batch":null}',
    '{"batch":["private-marker.json"]}',
    '{"batch":"private-marker.json","extra":1}',
    '{"terms":["private-marker"]}',
    '{"batch":"a.json"}{"batch":"b.json"}',
  ]
  const result = await run(root, chunks(lines.join('\n') + '\n'))
  assert.deepEqual(result, { ok: false, text: responses(...lines.map(() => invalid)) })
  assert.deepEqual(readdirSync(root), [])
})

test('bytes that are not UTF-8 are rejected as invalid requests', async (t) => {
  const root = folder(t)
  const broken = Buffer.concat([
    Buffer.from('{"batch":"'),
    Buffer.from([0xff]),
    Buffer.from('.json"}\n'),
  ])
  const truncated = Buffer.from([0x22, 0xc3])
  const result = await run(root, chunks(broken, truncated))
  assert.deepEqual(result, { ok: false, text: responses(invalid, invalid) })
  assert.deepEqual(readdirSync(root), [])
})

test('only a line over 4096 bytes is too long and the next line is still answered', async (t) => {
  const root = folder(t)
  const result = await run(root, chunks('x'.repeat(4096) + '\n' + 'x'.repeat(4097) + '\nx\n'))
  assert.deepEqual(result, { ok: false, text: responses(invalid, tooLong, invalid) })
})

test('a long line spread over many chunks produces a single error', async (t) => {
  const root = folder(t)
  const parts = Array.from({ length: 20 }, () => 'x'.repeat(1000))
  const result = await run(root, chunks(...parts, '\nx\n'))
  assert.deepEqual(result, { ok: false, text: responses(tooLong, invalid) })
  const unterminated = await run(root, chunks(...parts))
  assert.deepEqual(unterminated, { ok: false, text: responses(tooLong) })
})

test('framing survives any chunk split, CRLF and a missing final newline', async (t) => {
  const root = folder(t)
  writeFileSync(
    join(root, 'mission.json'),
    JSON.stringify({
      mode: 'explore',
      url: 'http://localhost:4010/',
      prompt: 'Inspect',
      environment: 'lab',
      authorized: true,
      documents: ['manual.md'],
    }),
  )
  writeFileSync(join(root, 'manual.md'), 'manual')
  writeFileSync(join(root, 'térms.json'), JSON.stringify({ terms: ['manual'] }))
  const request = '{"batch":"térms.json"}'
  const success = JSON.stringify({
    complete: true,
    files: [{ path: 'manual.md', kind: 'document', hits: [{ line: 1, text: 'manual' }] }],
    gaps: [],
  })
  const bytes = Buffer.from(request + '\r\n' + request)
  const expected = { ok: true, text: responses(success, success) }
  const single = Array.from(bytes, (byte) => Uint8Array.of(byte))
  assert.deepEqual(await run(root, chunks(...single)), expected)
  const inside = bytes.indexOf(Buffer.from('é')) + 1
  const split = chunks(bytes.subarray(0, inside), bytes.subarray(inside))
  assert.deepEqual(await run(root, split), expected)
  assert.deepEqual(await run(root, chunks(request + '\n')), {
    ok: true,
    text: responses(success),
  })
})

test('the request after the limit stops the stream and closes the input', async (t) => {
  const root = folder(t)
  let pulled = 0
  let closed = false
  async function* endless() {
    try {
      while (pulled < 1005) {
        pulled++
        yield Buffer.from('x\n')
      }
    } finally {
      closed = true
    }
  }
  const result = await run(root, endless())
  const accepted = Array.from({ length: 1000 }, () => invalid)
  assert.deepEqual(result, { ok: false, text: responses(...accepted, limitReached) })
  assert.equal(pulled, 1001)
  assert.equal(closed, true)
  assert.deepEqual(readdirSync(root), [])
})

test('each response is written before the next chunk is pulled', async (t) => {
  const root = folder(t)
  const { output, text } = collector()
  const seen: string[] = []
  async function* input() {
    yield Buffer.from('x\n')
    seen.push(text())
    yield Buffer.from('x\n')
    seen.push(text())
  }
  assert.equal(await streamContext(root, input(), output), false)
  assert.deepEqual(seen, [responses(invalid), responses(invalid, invalid)])
})

test('a failing output rejects the stream', async (t) => {
  const root = folder(t)
  const output = new Writable({
    write(_chunk, _encoding, done) {
      done(new Error('sink failed'))
    },
  })
  await assert.rejects(streamContext(root, chunks('x\n', 'x\n'), output), /sink failed/)
})
