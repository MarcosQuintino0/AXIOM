import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { chromium } from 'playwright'

import { counterPage, settlement } from '../../examples/settlement.js'
import { scenarioPlan } from '../../src/modules/scenarios/index.js'

test('counter persists a split reversal, preserves closed periods and rejects impossible returns', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'qa-settlement-'))
  const file = join(root, 'sales.sqlite')
  let app = settlement(file)
  t.after(() => {
    app.close()
    rmSync(root, { recursive: true, force: true })
  })
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage()
  page.setDefaultTimeout(5000)
  await page.route('**/*', async (route) => {
    const request = route.request()
    if (request.url() === 'http://lab.test/')
      return route.fulfill({ contentType: 'text/html', body: counterPage })
    assert.equal(request.url(), 'http://lab.test/action')
    try {
      await route.fulfill({ json: app.execute(request.postData()) })
    } catch {
      await route.fulfill({ status: 409, body: 'Rejected' })
    }
  })
  const read = async () => {
    await page.waitForFunction(
      () =>
        document.querySelector('output')?.textContent && !document.querySelector('button:disabled'),
    )
    return page.locator('output').innerText()
  }
  const click = async (name: string) => {
    await page.getByRole('button', { name, exact: true }).click()
    return read()
  }
  await page.goto('http://lab.test/')
  const initial = await read()
  assert.equal(await click('return-1'), 'Rejected')
  assert.equal(JSON.stringify(app.execute('view')), initial)
  await click('pay')
  await click('close')
  const first = await click('return-1')
  assert.deepEqual(JSON.parse(first), {
    paid: true,
    closed: true,
    returned: 1,
    stock: 9,
    current: 101,
    next: -51,
  })
  assert.equal(await click('return-1'), first)
  app.close()
  app = settlement(file)
  await page.reload()
  assert.equal(await read(), first)
  assert.deepEqual(JSON.parse(await click('return-2')), {
    paid: true,
    closed: true,
    returned: 2,
    stock: 10,
    current: 101,
    next: -101,
  })
})

test('one-factor comparisons distinguish ledger, rounding and replay defects from normal behavior', () => {
  const factors = { period: ['open', 'closed'], units: ['one', 'two'], retry: ['no', 'yes'] }
  const rules = factors.period.flatMap((period) =>
    factors.units.map((units) => ({
      id: period + units,
      when: { period, units },
      source: 'Ledger specification, section 3',
      expect:
        period === 'open'
          ? units === 'one'
            ? '50/0'
            : '0/0'
          : units === 'one'
            ? '101/-51'
            : '101/-101',
    })),
  )
  for (const [fault, vary] of [
    ['closed', 'period'],
    ['duplicate', 'retry'],
    ['rounding', 'units'],
  ] as const) {
    const { contrasts } = scenarioPlan({ factors, rules, vary, limit: 4 })
    assert.equal(contrasts.length, 4)
    for (const pair of contrasts) {
      assert.equal(pair.factor, vary)
      for (const variant of ['none', fault] as const) {
        const results = [pair.left, pair.right].map(({ values, expected }) => {
          const app = settlement(':memory:', variant)
          try {
            app.execute('pay')
            if (values.period === 'closed') app.execute('close')
            app.execute('return-1')
            if (values.retry === 'yes') app.execute('return-1')
            if (values.units === 'two') app.execute('return-2')
            const actual = app.execute('view')
            return (
              actual.current + '/' + actual.next === expected &&
              actual.stock === (values.units === 'one' ? 9 : 10)
            )
          } finally {
            app.close()
          }
        })
        assert.deepEqual(results, [true, variant === 'none'])
      }
    }
  }
})
