import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { measure } from '../../scripts/thermometer/measure.js'
import { compare, render, status } from '../../scripts/thermometer/report.js'

const reading = (id: string, defect: boolean, right: number, total = 1) => ({
  area: 'Area',
  id,
  defect,
  right,
  total,
  unstable: false,
})

test('names the case that got worse and why', () => {
  const readings = [
    reading('Area/lost', true, 0),
    reading('Area/noisy', false, 0),
    reading('Area/search', true, 3, 10),
  ]
  const difference = compare(
    { 'Area/lost': 1, 'Area/noisy': 1, 'Area/search': 5 },
    { 'Area/lost': 0, 'Area/noisy': 0, 'Area/search': 3 },
  )
  const text = render({
    readings,
    reference: difference,
    notMeasured: [],
    milliseconds: 1,
  })
  assert.match(text, /Contra a referência: PIOROU/)
  assert.match(text, /Area\/lost: piorou, deixou de achar o defeito/)
  assert.match(text, /Area\/noisy: piorou, deu alarme falso/)
  assert.match(text, /Area\/search: piorou, achava o defeito em 5 de 10 sementes e agora em 3/)
})

test('a removed case is worse, a gain does not hide a loss', () => {
  assert.equal(status(compare({ a: 1, b: 0 }, { a: 1 })), 'PIOROU')
  assert.equal(status(compare({ a: 1 }, { a: 1, b: 0 })), 'IGUAL')
  assert.equal(status(compare({ a: 0 }, { a: 1 })), 'MELHOROU')
  assert.equal(status(compare({ a: 1, b: 0 }, { a: 0, b: 1 })), 'MISTO')
})

test('a previous delivery without the product code is not measured', async (t) => {
  const empty = mkdtempSync(join(tmpdir(), 'qa-thermometer-'))
  t.after(() => rmSync(empty, { recursive: true, force: true }))
  const { readings, skipped } = await measure(empty)
  assert.deepEqual(readings, [])
  assert.equal(skipped.length, 5)
})
