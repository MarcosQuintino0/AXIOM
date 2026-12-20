import assert from 'node:assert/strict'
import test from 'node:test'

import { chromium, type Page } from 'playwright'

import { buildDashboard } from '../../scripts/observatory/dashboard.js'
import { buildOrbitGoals } from '../../scripts/observatory/goals/index.js'
import { currentRevision } from '../../scripts/observatory/report.js'

const root = process.cwd()
const areas = buildOrbitGoals(root)
const report = buildDashboard(root, [], currentRevision(root))
type Goal = (typeof areas)[number]['goals'][number]
const percent = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + '%'

async function open(t: test.TestContext) {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({ offline: true, viewport: { width: 1440, height: 960 } })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (r) => {
    if (/^https?:/.test(r.url())) errors.push(r.url())
  })
  t.after(() => assert.deepEqual(errors, []))
  await page.setContent(report)
  await page.locator('.v4-summary-grid').waitFor()
  return page
}

async function checkColumn(page: Page, goal: Goal) {
  const button = page.locator('[data-column="' + goal.id + '"]')
  const o = goal.observation
  const value = o ? percent((o.numerator * 100) / o.denominator) : '—'
  assert.equal(await button.locator('strong').innerText(), value)
  assert.equal(
    await button.locator('small').first().innerText(),
    o ? o.numerator + ' de ' + o.denominator : 'Sem medição',
  )
  const bound = goal.target.direction === 'at-most' ? 'Até ' : 'Mín. '
  assert.equal(await button.locator('b').innerText(), bound + percent(goal.target.percent))
  const positions = await button.locator('.v4-track').evaluate((track) => {
    const bar = track.querySelector('[data-result]')?.getBoundingClientRect()
    const target = track.querySelector('[data-target]')?.getBoundingClientRect()
    const box = track.getBoundingClientRect()
    return {
      height: box.height,
      bar: bar?.height,
      mark: target ? box.bottom - target.top - target.height / 2 : -1,
    }
  })
  assert.ok(positions.height > 0)
  assert.ok(
    Math.abs(positions.mark - (goal.target.percent * positions.height) / 100) < 0.6,
    goal.id,
  )
  if (o)
    assert.ok(
      Math.abs((positions.bar ?? -1) - (o.numerator * positions.height) / o.denominator) < 0.6,
      goal.id,
    )
  else assert.equal(positions.bar, undefined)
}

async function checkReading(page: Page, goal: Goal) {
  const button = page.locator('[data-column="' + goal.id + '"]')
  await button.click()
  const reading = page.locator('[data-reading]:visible')
  assert.equal(await reading.getAttribute('data-reading'), goal.id)
  assert.match(await reading.innerText(), /Exemplo/)
  assert.match(
    await reading.innerText(),
    goal.target.direction === 'at-most' ? /Quanto menos/ : /Quanto mais/,
  )
  await reading.locator('[data-individual]').click()
  const single = page.locator('[data-single]:visible')
  assert.equal(await single.getAttribute('data-single'), goal.id)
  const o = goal.observation
  assert.equal(
    await single.locator('.v4-detail-summary strong').innerText(),
    o ? percent(o.percent) : '—',
  )
  assert.equal(await single.locator('.v4-detail-bar').count(), goal.comparison ? 2 : o ? 1 : 0)
  await single.locator('.v4-detail-proof summary').click()
  for (const source of goal.sources) assert.ok((await single.innerText()).includes(source.path))
  if (o) {
    await single.locator('[data-demo]').press('Enter')
    assert.match(await single.innerText(), /Exemplo fictício/)
  } else assert.equal(await single.locator('[data-demo]').count(), 0)
  await single.locator('[data-back-chart]').press('Enter')
  assert.equal(await button.getAttribute('aria-pressed'), 'true')
  assert.equal(await page.locator('details.v4-detail-demo[open]').count(), 0)
}

test('all 21 category labels, measured bar heights, limits, readings and sources agree with the audited catalog', async (t) => {
  const page = await open(t)
  assert.equal(await page.locator('.v4-summary-card').count(), 6)
  let checked = 0
  for (const area of areas) {
    await page.locator('.v4-summary-card[data-v4-area="' + area.id + '"]').click()
    assert.equal(
      await page.locator('[data-v4-screen]:visible').getAttribute('data-v4-screen'),
      area.id,
    )
    assert.equal(await page.locator('[data-column]:visible').count(), area.goals.length)
    if (!area.goals.length) assert.ok(await page.locator('[data-empty-area]').isVisible())
    for (const goal of area.goals) {
      await checkColumn(page, goal)
      await checkReading(page, goal)
      checked++
    }
    await page.locator('[data-v4-area=home]').click()
  }
  assert.equal(checked, 21)
})

test('the V4 remains offline and readable through area switches, detail comparisons and technical reports', async (t) => {
  const page = await open(t)
  for (const width of [320, 390, 768, 1101, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    for (const item of await page.locator('.v4-side [data-v4-area]').all()) {
      await item.click()
      assert.equal(
        await page.locator('html').evaluate((el) => el.scrollWidth),
        width,
        await item.innerText(),
      )
      const screen = page.locator('[data-v4-screen]:visible')
      const last = screen.locator('[data-column]').last()
      if (await last.count()) {
        await last.click()
        await screen.locator('[data-reading]:visible [data-individual]').click()
        await screen.locator('.v4-switch button').first().click()
        assert.equal(await page.locator('html').evaluate((el) => el.scrollWidth), width)
        await screen.locator('[data-back-chart]:visible').click()
      }
    }
  }
  assert.deepEqual(await page.locator('.v4-cost-row strong').allTextContents(), [
    '10 de 12',
    '6 de 12',
    'US$ 0,79',
    'US$ 0,87',
    '48,49 s',
    '54,6 s',
  ])
  await page.locator('[data-technical]').click()
  assert.ok(await page.locator('#overview').isVisible())
  await page.locator('#v4-return').click()
  assert.ok(await page.locator('.v4-cost').first().isVisible())
})

test('opening the offline report with scripting disabled explains how to navigate', async (t) => {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({ javaScriptEnabled: false, offline: true })
  await page.setContent(report)
  assert.ok(await page.locator('noscript').isVisible())
  assert.match(await page.locator('noscript').innerText(), /Ative o JavaScript/)
})
