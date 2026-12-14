import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { pathToFileURL } from 'node:url'

import { chromium, type Page } from 'playwright'

import { groupHistory } from '../../scripts/observatory/history.js'
import type { Measurement, Observatory, SkillDetail } from '../../scripts/observatory/types.js'
import { renderObservatory } from '../../scripts/observatory/view/index.js'

const challenge = '<img src="https://example.invalid/no" onerror="alert(1)"></script>'
const initial: Measurement = {
  skill: 'qa-alpha',
  date: '2026-12-01',
  version: '1.0',
  metric: 'Reprodução',
  kind: 'outcome',
  protocol: 'Fixed cases',
  model: 'Agent A',
  passed: 5,
  total: 10,
  source: 'docs/demo.md',
  note: 'Laboratório simulado',
}

function sample(): Observatory {
  const skill: SkillDetail = {
    name: 'qa-alpha',
    category: 'Execução',
    purpose: 'Reproduzir um caso',
    metric: 'Reprodução de achados',
    tools: ['browser'],
    limits: ['Somente laboratório'],
    missingInput: 'Pedir a missão',
    cases: [
      {
        kind: 'behavior',
        id: 'trial',
        request: 'Simular um erro',
        expectedSkill: 'qa-alpha',
        expectation: 'Reproduzir',
        input: { value: 'unused input' },
        output: { value: 'unused output' },
      },
    ],
    checks: [{ name: 'Input', passed: true, detail: 'Valid example' }],
    series: groupHistory([
      { ...initial, date: '2026-12-02', version: '2.0', passed: 8 },
      initial,
      { ...initial, version: 'A', metric: 'Triagem', kind: 'behavior', passed: 1, total: 1 },
      { ...initial, date: '2026-12-03', version: 'B', passed: 2, total: 4 },
      { ...initial, version: '3.0', metric: 'Controle', passed: 9 },
      { ...initial, version: '4.0', metric: 'Controle', passed: 7 },
    ]),
  }
  return {
    revision: 'abcdef',
    generatedAt: '2026-12-14T02:00:00.000Z',
    skills: [
      skill,
      {
        ...skill,
        name: 'qa-beta',
        category: 'Auditoria',
        series: [],
        purpose: challenge,
        checks: [{ name: 'Data', passed: false, detail: 'No examples' }],
      },
    ],
    engineering: [
      {
        version: '10',
        date: initial.date,
        source: 'local',
        tests: 40,
        unsafe: 2,
        depth: 12,
        complexity: 15,
        longFunctions: 9,
        longFiles: 2,
      },
      {
        version: '11',
        date: '2026-12-04',
        source: 'new',
        tests: 50,
        unsafe: 0,
        depth: 10,
        complexity: 16,
        longFunctions: 7,
        longFiles: 2,
      },
    ],
  }
}

async function openDashboard(context: TestContext, data: Observatory): Promise<Page> {
  const folder = mkdtempSync(join(tmpdir(), 'observatory-'))
  context.after(() => rmSync(folder, { force: true, recursive: true }))
  const file = join(folder, 'dashboard.html')
  const html = renderObservatory(data)
  assert.doesNotMatch(html, /unused (input|output)/)
  writeFileSync(file, html)
  const browser = await chromium.launch()
  context.after(() => browser.close())
  const page = await browser.newPage({ offline: true, viewport: { width: 1370, height: 940 } })
  page.setDefaultTimeout(4000)
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('request', (request) => {
    if (!request.url().startsWith('file:')) errors.push(request.url())
  })
  context.after(() => assert.deepEqual(errors, []))
  await page.goto(pathToFileURL(file).href)
  return page
}

async function noOverflow(page: Page) {
  const width = await page.evaluate(() => ({
    width: document.documentElement.clientWidth,
    content: document.documentElement.scrollWidth,
  }))
  assert.equal(width.width, width.content)
}

test('offline charts keep cohorts separate, show changes in percentage points and distinguish experiments', async (context) => {
  const page = await openDashboard(context, sample())
  const detail = page.locator('[data-detail]:visible')
  const current = detail.locator('[data-series]:visible')
  assert.equal(await current.locator('.score').innerText(), '80%')
  assert.equal(await current.locator('.score-line .delta').innerText(), '+30 p.p.')
  assert.match(await current.innerText(), /01\/12\/2026.*50%/)
  assert.equal(await current.locator('.dot').count(), 2)
  assert.equal(await current.locator('polyline').getAttribute('points'), '0,50 100,20')
  const picker = detail.getByRole('combobox')
  await picker.selectOption('1')
  assert.equal(await current.locator('.dot,.delta').count(), 0)
  assert.match(await current.innerText(), /Sem par comparável/)
  assert.match(await current.innerText(), /2 de 4/)
  await picker.selectOption('2')
  assert.equal(await current.locator('.pairs li').count(), 2)
  assert.equal(await current.locator('.dot').count(), 0)
  assert.match(await current.innerText(), /mesma data/)
  assert.equal(await current.locator('.score-line .delta.loss').innerText(), '-20 p.p.')
  await picker.selectOption('3')
  assert.match(await current.innerText(), /Um único caso/)
  await detail.getByRole('button', { name: 'Testes' }).click()
  assert.match(await detail.innerText(), /Simular um erro/)
  assert.match(await detail.innerText(), /Casos propostos/)
  await detail.getByRole('button', { name: 'Perfil' }).click()
  assert.match(await detail.innerText(), /Pedir a missão/)
  await noOverflow(page)
})

test('catalog filters remain usable at mobile widths and never turn missing data into zero scores', async (context) => {
  const page = await openDashboard(context, sample())
  await page.setViewportSize({ width: 360, height: 780 })
  const current = page.locator('[data-detail]:visible')
  await noOverflow(page)
  const status = page.getByLabel('Medições e falhas')
  await status.selectOption('outcome')
  assert.equal(await page.locator('[data-row]:visible').count(), 1)
  await status.selectOption('no')
  assert.match(await current.innerText(), /Sem medições históricas/)
  assert.match(await current.innerText(), /Falhas de contrato/)
  assert.equal(await current.locator('img,.score,.plot').count(), 0)
  assert.ok((await current.innerText()).includes(challenge))
  const search = page.getByRole('searchbox')
  await search.fill('alpha')
  assert.equal(await page.locator('[data-detail]:visible').count(), 0)
  await page.getByRole('button', { name: 'Limpar filtros' }).click()
  await search.fill('BÊTA')
  assert.equal(await current.locator('h2').innerText(), 'qa-beta')
  await search.fill('')
  await page.getByLabel('Categoria').selectOption('Execução')
  assert.equal(await current.locator('h2').innerText(), 'qa-alpha')
  await page.getByRole('button', { name: 'Engenharia' }).click()
  assert.equal(await page.locator('.engineering-card').count(), 6)
  assert.equal(
    await page
      .locator('.engineering-card')
      .filter({ hasText: 'Complexidade' })
      .locator('.loss')
      .innerText(),
    '+1',
  )
  await noOverflow(page)
  await page.getByRole('button', { name: 'Skills', exact: true }).click()
  await page.locator('[data-row]:visible').first().click()
  assert.equal(
    await current.locator('h2').evaluate((node) => node === document.activeElement),
    true,
  )
  await noOverflow(page)
})

test('a single routing miss is separate from both contract checks and outcome measurements', async (context) => {
  const data = sample()
  const first = data.skills[0]
  assert.ok(first)
  first.series = groupHistory([
    {
      ...initial,
      kind: 'behavior',
      protocol: 'Roteamento v1',
      metric: 'Ativação correta',
      passed: 0,
      total: 1,
    },
  ])
  const page = await openDashboard(context, data)
  assert.equal(await page.locator('.stats dd').last().innerText(), '0 / 2')
  const series = page.locator('[data-series]:visible')
  assert.match(await series.innerText(), /Um erro de seleção indica encaminhamento incorreto/)
  assert.equal(await series.locator('.score').innerText(), '0 de 1')
  assert.equal(await series.locator('.delta,.plot,.pairs').count(), 0)
  await page.getByLabel('Medições e falhas').selectOption('fail')
  assert.equal(await page.locator('[data-row]:visible b').innerText(), 'qa-beta')
})

test('repeated alternatives never create an artificial gain between stable versions', async (context) => {
  const data = sample()
  const first = data.skills[0]
  assert.ok(first)
  first.series = groupHistory(
    ['2026-12-01', '2026-12-02'].flatMap((date) => [
      { ...initial, date, version: 'A', passed: 5 },
      { ...initial, date, version: 'B', passed: 8 },
    ]),
  )
  assert.deepEqual(
    first.series.map((group) => [group.variant, group.delta]),
    [
      ['A', 0],
      ['B', 0],
    ],
  )
  const page = await openDashboard(context, data)
  const select = page.locator('[data-metric]:visible')
  for (const [index, label] of ['A', 'B'].entries()) {
    assert.ok(
      (await select.locator('option').nth(index).innerText()).includes(' · ' + label + ' · '),
    )
    await select.selectOption(String(index))
    const series = page.locator('[data-series]:visible')
    assert.equal(await series.locator('.history li').count(), 2)
    assert.doesNotMatch(await series.innerText(), /30 p\.p\./)
  }
})
