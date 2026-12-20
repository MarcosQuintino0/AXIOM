import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import { chromium, type Page } from 'playwright'

import { buildDashboard } from '../../scripts/observatory/dashboard.js'
import { buildOrbitGoals } from '../../scripts/observatory/goals/index.js'
import { currentRevision } from '../../scripts/observatory/report.js'
import { laboratory, studyPreview } from '../../scripts/observatory/view/laboratory.js'

const root = process.cwd()
const goals = buildOrbitGoals(root)
const report = buildDashboard(root, [], currentRevision(root))

async function open(t: test.TestContext) {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({ offline: true })
  page.setDefaultTimeout(5000)
  const errors: string[] = []
  page.on('request', (r) => {
    if (/^https?:/.test(r.url())) errors.push(r.url())
  })
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setContent(report)
  await page.locator('[data-technical]').click()
  await page.waitForSelector('#orbit-nav')
  t.after(() => assert.deepEqual(errors, []))
  return page
}

function screen(page: Page, id: string) {
  return page.locator('[data-page][aria-controls="' + id + '"]')
}

test('the offline shell keeps every route, two-digit tick and control legible at compact and desktop widths', async (t) => {
  const page = await open(t)
  const buttons = page.locator('[data-page]')
  assert.equal(await buttons.count(), 14)
  for (const width of [320, 390, 768, 1060, 1280, 1440]) {
    await page.setViewportSize({ width, height: 820 })
    await screen(page, 'overview').click()
    const ticks = page.locator('#overview .orbit-plot > div:not(.orbit-trace) > span')
    assert.deepEqual(await ticks.allTextContents(), ['24', '18', '12', '6', '0'])
    assert.ok(
      await ticks.evaluateAll((nodes) =>
        nodes.every(
          (node) => node.clientHeight <= Math.ceil(parseFloat(getComputedStyle(node).lineHeight)),
        ),
      ),
    )
    assert.deepEqual(
      await buttons.evaluateAll((nodes) =>
        nodes
          .filter((node) => node.scrollWidth > node.clientWidth + 1)
          .map((node) => node.textContent),
      ),
      [],
      String(width),
    )
    for (const button of await buttons.all()) {
      await button.click()
      const id = await button.getAttribute('aria-controls')
      assert.equal(await page.locator('[data-screen]:visible').getAttribute('id'), id)
      assert.equal(
        await page.locator('html').evaluate((el) => el.scrollWidth),
        width,
        String(width) + ' ' + id,
      )
    }
  }
  await page.getByRole('button', { name: 'Recolher menu' }).click()
  await screen(page, 'overview').click()
  assert.equal(await page.locator('#orbit-toggle').getAttribute('aria-expanded'), 'false')
  await page.getByRole('button', { name: 'Expandir menu' }).click()
  assert.equal(await page.locator('#orbit-toggle').getAttribute('aria-expanded'), 'true')
})

test('the published ranking, delivery and investigation fractions agree with each underlying research row', async (t) => {
  const page = await open(t)
  await page.locator('#overview .orbit-priorities button').first().click()
  const source = readFileSync('evals/results/busca-retomada.md', 'utf8')
  const records = source.split(/\r?\n/).filter((line) => /^\| [LSH] \|/.test(line))
  assert.equal(records.length, 9)
  const rows = page.locator('#laboratory tbody tr')
  assert.equal(await rows.count(), 9)
  for (const [index, line] of records.entries()) {
    const [method, size, ranks, sent, abstentions] = line
      .split('|')
      .slice(1)
      .map((cell) => cell.trim())
    const [first, three] = String(ranks).split(' / ')
    const [correct, total] = String(sent).split(' / ').map(Number)
    const expected =
      new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 }).format(
        (100 * Number(correct)) / Number(total),
      ) + '%'
    const text = await rows.nth(index).locator('th,td').allTextContents()
    assert.equal(
      text[0],
      new Map([
        ['L', 'Lexical · BM25'],
        ['S', 'Semântica'],
        ['H', 'Híbrida · sem corte'],
      ]).get(String(method)),
    )
    assert.deepEqual(text.slice(1), [
      size === '1000' ? '1.000' : size,
      first + '/24',
      three + '/24',
      correct + '/' + total,
      expected,
      abstentions,
    ])
  }
  const findings = readFileSync('evals/results/investigacao-f3.md', 'utf8')
  const blocks = page.locator('#laboratory [data-block]')
  assert.equal(await blocks.count(), 6)
  for (const block of await blocks.all()) {
    const key = await block.getAttribute('data-block')
    const score = await block.locator('b').innerText()
    assert.ok(findings.includes('| ' + key + ' | B | ' + score + ' |'))
  }
  assert.deepEqual(
    await page.locator('#laboratory .orbit-step:not([data-block]) b').allTextContents(),
    ['24/24', '20/24', '17/24', '13/24'],
  )
  assert.match(await page.locator('#laboratory').innerText(), /não usava IA/)
})

test('home, area and diagnosis links open the matching evidence, with no stale filters', async (t) => {
  const page = await open(t)
  await page.locator('.orbit-top button').click()
  const cards = page.locator('[data-orbit-goal-row]:visible')
  const all = goals.flatMap((area) => area.goals)
  assert.equal(await cards.count(), all.length)
  await page.locator('#goals input[type=search]').fill('inexistente___')
  assert.equal(await cards.count(), 0)
  for (const area of goals) {
    await page.locator('#orbit-nav [data-area="' + area.id + '"]').click()
    assert.deepEqual(
      await cards.evaluateAll((rows) => rows.map((r) => r.getAttribute('data-id'))),
      area.goals.map((g) => g.id),
    )
  }
  await screen(page, 'diagnosis').click()
  const problems = page.locator('#diagnosis [data-goal-id]')
  assert.equal(await problems.count(), all.filter((goal) => goal.status !== 'met').length)
  const button = problems.first()
  const id = await button.getAttribute('data-goal-id')
  await button.click()
  assert.ok(await page.locator('#goals [data-id="' + id + '"] details[open]').isVisible())
  await page.locator('.orbit-top button').click()
  assert.equal(await cards.count(), all.length)
})

test('missing evidence suppresses highlights and only the affected laboratory', () => {
  assert.doesNotMatch(studyPreview(), /orbit-plot/)
  assert.doesNotMatch(laboratory(), /<table>|data-block/)
  for (const study of ['EXP-0015', 'EXP-0013']) {
    assert.match(studyPreview([study]), /Prioridades em revisão/)
    assert.doesNotMatch(studyPreview([study]), /orbit-plot/)
    assert.ok(laboratory([study]).includes(study + ' · Fonte ausente'))
  }
  assert.doesNotMatch(laboratory(['EXP-0015']), /<table>/)
  assert.match(laboratory(['EXP-0015']), /data-block/)
  assert.doesNotMatch(laboratory(['EXP-0013']), /data-block/)
  assert.match(laboratory(['EXP-0013']), /<table>/)
})

test('the generated report separates a measured zero, an incomplete sample, and the two 99% results', async (t) => {
  const page = await open(t)
  await screen(page, 'goals').click()
  const expected = [
    ['automation-m02', '297 de 300', '99%', 'Pelo menos 90%', 'Meta atingida'],
    ['automation-m08', '198 de 200', '99%', 'Pelo menos 100%', 'Fora da meta'],
    ['automation-instability', '0 de 98', '0%', 'No máximo 1%', 'Avaliação bloqueada'],
    ['knowledge-abstention', '12 de 12', '100%', 'Pelo menos 98%', 'Amostra insuficiente'],
    ['harness-equivalent-retries', '0 de 2', '0%', 'No máximo 0%', 'Meta atingida'],
    ['investigation-detection', '2 de 8', '25%', 'Pelo menos 90%', 'Amostra insuficiente'],
  ] as const
  for (const [id, count, value, target, status] of expected) {
    const card = page.locator('#goals [data-id="' + id + '"]')
    assert.ok((await card.innerText()).includes(count), id)
    assert.deepEqual(await card.locator('dd strong').allTextContents(), [value, target])
    assert.equal(await card.locator('.orbit-goal-status').innerText(), status)
  }
  assert.match(
    await page.locator('#goals [data-id="automation-instability"]').innerText(),
    /98 resultados de 100 previstos/,
  )
  await screen(page, 'usage').click()
  assert.ok(await page.locator('#usage-study').isVisible())
  await screen(page, 'executions').click()
  assert.ok(await page.locator('#execution-study').isVisible())
})
