import assert from 'node:assert/strict'
import test from 'node:test'

import { inspectIntegrity } from '../../scripts/gates/integrity.js'

function source(body: string) {
  return new Map([
    [
      'tests/unit/amount.test.ts',
      "import test from 'node:test';import assert from 'node:assert/strict';test('amount',()=>{" +
        body +
        '})',
    ],
  ])
}

test('a constant cannot replace an observed value, even when the assertion stays unchanged', () => {
  const previous = source('const total=calculate(items);assert.equal(total,100)')
  for (const body of [
    'const total=100;assert.equal(total,100)',
    'assert.equal(50+50,100)',
    'assert.equal(100,100)',
    'const price=50;const total=2*price;assert.equal(total,100)',
    'const total=100;readTotals().forEach(total=>assert.equal(total,100));assert.equal(total,100)',
    'assert.ok(true)',
    'assert.equal((-1 as number),-1)',
  ]) {
    const report = inspectIntegrity(source(body), previous, false)
    assert.match(report.errors.join(' '), /constant/i, body)
  }
  assert.match(inspectIntegrity(source(''), previous, false).errors.join(' '), /empty/i)
  assert.match(
    inspectIntegrity(source('assert.equal(1+1,2)'), previous, true).errors.join(' '),
    /regression/,
  )
})

test('real observations and helper-based tests are preserved', () => {
  for (const body of [
    'const expected=100;assert.equal(calculate(items),expected)',
    'const total=100;readTotals().forEach(total=>assert.equal(total,100))',
    'const total=100;{const {total}=calculate();assert.equal(total,100)}',
    'const total=100;{let total;total=calculate();assert.equal(total,100)}',
    'const total=100;readTotals().forEach(([{value:total}])=>assert.equal(total,100))',
    'const total=100;for(const total of readTotals()){assert.equal(total,100)}',
    'verifyReport(report)',
    'const total=100;assert.equal(total,calculate(items))',
    'const total=100;{const total=calculate(items);assert.equal(total,100)}',
    'assert.throws(()=>run())',
    'assert.ok(result)',
  ]) {
    assert.deepEqual(inspectIntegrity(source(body), new Map(), false).errors, [], body)
  }
})
