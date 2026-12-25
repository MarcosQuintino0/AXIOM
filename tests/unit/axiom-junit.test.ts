import assert from 'node:assert/strict'
import { test } from 'node:test'
import { deflateRawSync } from 'node:zlib'

import { readReport } from '../../src/modules/axiom/junit.js'
import { readZipped } from '../../src/modules/axiom/unzip.js'

const escape = String.fromCodePoint(27)
const cdata = (text: string) => `<![CDATA[${text}]]>`
const report = (cases: string) =>
  `<testsuites id="" name="" tests="1" failures="0" time="2.5">\n<testsuite name="api.spec.ts" hostname="chromium" tests="1">\n${cases}\n</testsuite>\n</testsuites>`
const failureText = [
  '  [chromium] › api.spec.ts:10:3 › Clientes › recusa ──────',
  '',
  `    Error: ${escape}[2mexpect(${escape}[31mreceived${escape}[39m).toBe(expected)${escape}[0m`,
  '',
  `    Expected: ${escape}[32m400${escape}[39m`,
  `    Received: ${escape}[31m201${escape}[39m`,
  '',
  "      > 12 |   expect(response.status()).toBe(400) // a < b && '&amp;'",
].join('\n')

test('reads the shape that Playwright writes', () => {
  const results = readReport(
    report(
      [
        '<testcase name="Clientes › cria &quot;novo&quot; &#233;&#x41;" classname="api.spec.ts" time="0.4"/>',
        '<testcase name="Clientes › recusa" classname="api.spec.ts" time="0.6">',
        `<system-out>${cdata('<testcase name="fake"></testcase>')}</system-out>`,
        `<failure message="api.spec.ts:10:3 › recusa &lt;x&gt;" type="FAILURE">${cdata(failureText)}</failure>`,
        '</testcase>',
        '<testcase name="Clientes › depois" classname="api.spec.ts" time="0"><skipped></skipped></testcase>',
      ].join('\n'),
    ),
  )
  assert.deepEqual(
    results.map((item) => [item.name, item.status]),
    [
      ['Clientes › cria "novo" éA', 'passed'],
      ['Clientes › recusa', 'failed'],
      ['Clientes › depois', 'skipped'],
    ],
  )
  const failed = results[1]
  assert.equal(failed?.file, 'api.spec.ts')
  assert.equal(failed?.seconds, 0.6)
  assert.equal(failed?.message, 'api.spec.ts:10:3 › recusa <x>')
  assert.equal(failed?.expected, '400')
  assert.equal(failed?.received, '201')
  assert.ok(failed?.detail.includes("a < b && '&amp;'"), 'CDATA text is kept as written')
  assert.ok(!failed?.detail.includes(escape))
})

test('a ">" inside an attribute of the testcase does not cut it', () => {
  const [result] = readReport(
    report('<testcase name="total > 0" classname="a" time="1"></testcase>'),
  )
  assert.equal(result?.name, 'total > 0')
  assert.equal(result?.status, 'passed')
})

test('refuses what is not a report and accepts an empty one', () => {
  for (const text of ['', 'not xml', '<html></html>', '{"tests":1}', '<testsuiteX/>'])
    assert.throws(() => readReport(text), /não reconhecido/)
  assert.deepEqual(readReport('<testsuites tests="0"></testsuites>'), [])
})

test('a big report and unterminated input end in a few seconds', () => {
  const one = `<testcase name="caso" classname="a.spec.ts" time="0.1"><failure message="m">${cdata('Expected: 1\nReceived: 2\n' + 'x'.repeat(900))}</failure></testcase>\n`
  const big = report(one.repeat(Math.ceil((2 * 1024 * 1024) / one.length)))
  const open = report('<testcase name="a">' + '<failure message="x' + 'y'.repeat(2 * 1024 * 1024))
  const started = performance.now()
  assert.ok(readReport(big).length > 1000)
  readReport(open)
  assert.ok(performance.now() - started < 4000)
})

test('tags printed inside CDATA of a passing test do not change its result', () => {
  const printed = (text: string) =>
    readReport(
      report(`<testcase name="ok" time="1"><system-out>${cdata(text)}</system-out></testcase>`),
    )[0]?.status
  assert.equal(printed('server said <error code="1">no</error>'), 'passed')
  assert.equal(printed('<failure/>'), 'passed')
  assert.equal(printed('<skipped/>'), 'passed')
})

test('a closing tag printed inside the failure text does not cut it', () => {
  const text = 'body was <error>x</error>\nExpected: 400\nReceived: 201'
  const [result] = readReport(
    report(`<testcase name="a"><failure message="m">${cdata(text)}</failure></testcase>`),
  )
  assert.equal(result?.expected, '400')
  assert.equal(result?.received, '201')
})

test('a ">" inside the failure message attribute is part of the message', () => {
  const [result] = readReport(
    report(
      `<testcase name="a"><failure message="total > 0" type="FAILURE">${cdata('Expected: 1')}</failure></testcase>`,
    ),
  )
  assert.equal(result?.message, 'total > 0')
  assert.equal(result?.detail, 'Expected: 1')
})

test('tokens printed by a test never reach the screen', () => {
  const token = 'ghp_' + 'A1b2'.repeat(9)
  const text = `Expected: 200\nReceived: 401\n  - authorization: Bearer ${token}`
  const [result] = readReport(
    report(
      `<testcase name="a"><failure message="sent ${token}">${cdata(text)}</failure></testcase>`,
    ),
  )
  assert.ok(!JSON.stringify(result).includes(token))
})

/** Smallest valid zip: local headers, central directory and end record. */
function zip(files: [string, string][], method: 0 | 8) {
  const parts: Buffer[] = []
  const central: Buffer[] = []
  let offset = 0
  for (const [name, text] of files) {
    const raw = Buffer.from(text)
    const body = method === 8 ? deflateRawSync(raw) : raw
    const path = Buffer.from(name)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(method, 8)
    local.writeUInt32LE(body.length, 18)
    local.writeUInt32LE(raw.length, 22)
    local.writeUInt16LE(path.length, 26)
    const entry = Buffer.alloc(46)
    entry.writeUInt32LE(0x02014b50, 0)
    entry.writeUInt16LE(method, 10)
    entry.writeUInt32LE(body.length, 20)
    entry.writeUInt32LE(raw.length, 24)
    entry.writeUInt16LE(path.length, 28)
    entry.writeUInt32LE(offset, 42)
    parts.push(local, path, body)
    central.push(entry, path)
    offset += 30 + path.length + body.length
  }
  const directory = Buffer.concat(central)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(files.length, 10)
  end.writeUInt32LE(directory.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...parts, directory, end])
}

test('reads the wanted file from stored and deflated zips', () => {
  for (const method of [0, 8] as const) {
    const data = zip(
      [
        ['readme.txt', 'no'],
        ['results/junit.xml', '<testsuites>é</testsuites>'],
      ],
      method,
    )
    assert.deepEqual(readZipped(data, '.xml'), ['<testsuites>é</testsuites>'])
    assert.deepEqual(readZipped(data, '.json'), [])
  }
})

test('a corrupted zip gives an Error', () => {
  const good = zip([['junit.xml', 'x'.repeat(500)]], 8)
  const badBody = Buffer.from(good)
  badBody.fill(0xff, 39, 45)
  for (const data of [Buffer.alloc(0), Buffer.from('<html>'), good.subarray(0, 40), badBody])
    assert.throws(() => readZipped(data, '.xml'), Error)
  const huge = zip([['junit.xml', 'x'.repeat(9 * 1024 * 1024)]], 8)
  assert.throws(() => readZipped(huge, '.xml'), Error)
})

test('every damaged zip is explained in the same words, not in Node English', () => {
  const good = zip([['junit.xml', 'x'.repeat(500)]], 8)
  const badBody = Buffer.from(good)
  badBody.fill(0xff, 39, 45)
  const lostStart = Buffer.from(good.subarray(good.length - 22))
  for (const data of [badBody, lostStart, good.subarray(good.length - 30)])
    assert.throws(() => readZipped(data, '.xml'), /ilegível/)
})

test('a report too long to read whole is refused, not cut', () => {
  const many = '<testcase name="ok"/>'.repeat(10_000) + '<testcase name="x"><failure/></testcase>'
  assert.throws(() => readReport(report(many)), /passa de 10000 testes/)
})
