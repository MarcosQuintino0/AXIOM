import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'

import { chromium } from 'playwright'

import { buildOrbitGoals, type OrbitGoalArea } from '../../scripts/observatory/goals/index.js'
import type { Observatory } from '../../scripts/observatory/types.js'
import type { DashboardRun } from '../../scripts/observatory/view/hub.js'
import { renderObservatory } from '../../scripts/observatory/view/index.js'

type Goal = OrbitGoalArea['goals'][number]

const source = { label: 'Ata do teste sintético', path: 'evals/results/demo.md' }
const challenge = '<img src="https://example.invalid/goal" onerror="alert(1)">'
const observation = {
  numerator: 0,
  denominator: 6,
  percent: 0,
  plannedDenominator: null,
  date: '2026-12-12',
  label: 'Referência de laboratório',
  scope: 'Exercício sintético público',
  unit: 'relatos avaliados',
  source,
}

const frozen: Goal = {
  id: 'inconclusive',
  label: 'Relatos inconclusivos',
  description: 'Mede casos que terminam sem decisão.',
  formula: 'Relatos inconclusivos ÷ total de relatos avaliados',
  target: { direction: 'at-most', percent: 0, authority: 'frozen', minimumSample: 5 },
  observation,
  status: 'met',
  thresholdResult: 'met',
  sources: [source],
  comparison: {
    previous: { ...observation, numerator: 3, percent: 50, label: 'Alternativa de laboratório' },
    deltaPoints: -50,
    note: 'Alternativas na mesma rodada.',
  },
  blockers: [],
}

const sample: Observatory = {
  generatedAt: '2026-12-19T10:01:02Z',
  revision: 'synthetic-goals',
  skills: [],
  engineering: [],
}

const baseRun: DashboardRun = {
  map: { revision: sample.revision, commits: 0, nodes: [], issues: [] },
  results: [],
}

const areas: OrbitGoalArea[] = [
  {
    id: 'investigation',
    label: 'Investigação',
    description: 'Mede o desempenho de cada investigação.',
    goals: [
      frozen,
      {
        ...frozen,
        id: 'replay',
        label: 'Reprodução independente',
        formula: challenge,
        target: { direction: 'at-least', percent: 90, authority: 'proposed', minimumSample: 25 },
        observation: { ...observation, numerator: 6, percent: 100 },
        status: 'insufficient',
        thresholdResult: 'met',
        comparison: null,
        blockers: ['A rodada tem apenas seis casos elegíveis.'],
      },
    ],
  },
  {
    id: 'automation',
    label: 'Automação',
    description: 'Mede a qualidade dos testes.',
    goals: [
      {
        ...frozen,
        id: 'critical',
        label: 'Cobertura de críticos',
        target: { direction: 'at-least', percent: 100, authority: 'proposed', minimumSample: null },
        observation: null,
        status: 'unmeasured',
        thresholdResult: null,
        comparison: null,
        blockers: ['Ainda falta uma rodada aplicável.'],
      },
      {
        ...frozen,
        id: 'repetition',
        label: 'Repetição planejada',
        observation: { ...observation, plannedDenominator: 8 },
        status: 'blocked',
        thresholdResult: null,
        comparison: null,
        blockers: ['Faltam duas verificações previstas.'],
      },
    ],
  },
  {
    id: 'security',
    label: 'Segurança defensiva',
    description: 'Evidência publicada de segurança defensiva.',
    goals: [],
    availabilityNote: 'Falta um critério de avaliação público desta área.',
    sources: [source],
  },
]

async function openGoals(context: TestContext, run: DashboardRun) {
  const browser = await chromium.launch()
  context.after(() => browser.close())
  const page = await browser.newPage({ offline: true, viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(5000)
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('request', (request) => {
    if (/^https?:/.test(request.url())) errors.push(request.url())
  })
  context.after(() => assert.deepEqual(errors, []))
  await page.setContent(renderObservatory(sample, run))
  await page.locator('[data-technical]').click()
  await page.locator('#overview .orbit-goals').waitFor()
  return page
}

test('goal details distinguish a measured zero, an absent observation and a partial sample', async (context) => {
  const page = await openGoals(context, { ...baseRun, goals: areas })
  const summary = page.locator('#overview .orbit-goal-summary')
  assert.equal(await summary.locator('[data-state="met"] dd strong').innerText(), '1')
  assert.equal(await summary.locator('[data-state="unmeasured"] dd strong').innerText(), '1')
  await page.locator('#overview .orbit-goals [data-jump="goals"]').click()
  const zero = page.locator('#goals [data-id="inconclusive"]')
  assert.match(await zero.innerText(), /Observação registrada\s+0%\s+0 de 6 relatos avaliados/)
  assert.match(await zero.innerText(), /Critério congelado\s+No máximo 0%/)
  await zero.locator('summary').click()
  assert.match(await zero.innerText(), /-50 p.p./)
  assert.match(await zero.innerText(), /Alternativas na mesma rodada/)
  assert.match(await zero.innerText(), /evals\/results\/demo.md/)
  const absent = page.locator('#goals [data-id="critical"]')
  assert.match(await absent.innerText(), /Observação registrada\s+Indisponível/)
  assert.equal(await absent.locator('.orbit-goal-track i').count(), 0)
  const preliminary = page.locator('#goals [data-id="replay"]')
  assert.match(await preliminary.innerText(), /Amostra insuficiente/)
  assert.match(await preliminary.innerText(), /Meta proposta\s+Pelo menos 90%/)
  assert.match(await preliminary.innerText(), /o valor ficou dentro da meta/)
  await preliminary.locator('summary').click()
  assert.match(await preliminary.innerText(), /Amostra mínima de 25/)
  assert.ok((await preliminary.innerText()).includes(challenge))
  assert.equal(await preliminary.locator('img').count(), 0)
  const blocked = page.locator('#goals [data-id="repetition"]')
  assert.match(await blocked.innerText(), /6 resultados de 8 previstos/)
  assert.match(await blocked.innerText(), /Avaliação bloqueada/)
})

test('catalog filters compose and a maturity shortcut clears them and opens the selected details', async (context) => {
  const page = await openGoals(context, { ...baseRun, goals: areas })
  await page.locator('[data-page][aria-controls="goals"]').click()
  const goals = page.locator('#goals')
  const rows = goals.locator('[data-orbit-goal-row]:visible')
  await goals.getByRole('searchbox').fill('REPRODUCAO')
  assert.equal(await rows.locator('h4').innerText(), 'Reprodução independente')
  await goals.getByLabel('Tipo de meta').selectOption('frozen')
  assert.equal(await rows.count(), 0)
  assert.ok(await goals.getByText('Nenhuma meta corresponde aos filtros.').isVisible())
  await goals.getByRole('button', { name: 'Limpar filtros' }).click()
  assert.equal(await rows.count(), 4)
  await goals.getByLabel('Situação').selectOption('met')
  assert.equal(await rows.locator('h4').innerText(), 'Relatos inconclusivos')

  await goals.getByRole('button', { name: 'Mapa de maturidade' }).click()
  const maturity = page.locator('#maturity')
  assert.match(
    await maturity.locator('li').filter({ hasText: 'Cobertura de críticos' }).innerText(),
    /Sem observação/,
  )
  assert.match(
    await maturity.locator('li').filter({ hasText: 'Repetição planejada' }).innerText(),
    /Evidência parcial/,
  )
  await maturity.getByRole('button', { name: 'Repetição planejada' }).click()
  assert.equal(await goals.getByLabel('Área', { exact: true }).inputValue(), 'automation')
  assert.equal(await goals.getByLabel('Situação').inputValue(), '')
  assert.equal(await rows.count(), 2)
  const selected = rows.filter({ hasText: 'Repetição planejada' })
  assert.equal(await selected.locator('details[open]').count(), 1)
  assert.equal(
    await selected.locator('h4').evaluate((heading) => heading === document.activeElement),
    true,
  )
})

test('goals and evidence views fit mobile widths with an open detail', async (context) => {
  const page = await openGoals(context, { ...baseRun, goals: areas })
  for (const width of [320, 1440]) {
    await page.setViewportSize({ width, height: 820 })
    await page.locator('[data-page][aria-controls="goals"]').click()
    const detail = page.locator('#goals [data-id="replay"] details')
    if ((await detail.getAttribute('open')) === null) await detail.locator('summary').click()
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
    await page.locator('[data-page][aria-controls="maturity"]').click()
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
  }
})

test('an unavailable catalog remains explicitly unavailable instead of reporting zero targets', async (context) => {
  const page = await openGoals(context, baseRun)
  await page.locator('[data-page][aria-controls="goals"]').click()
  assert.match(await page.locator('#goals').innerText(), /Catálogo de metas indisponível/)
  assert.equal(await page.locator('#goals .orbit-goal-summary').count(), 0)
})

test('an area without goals retains its availability note in the catalog and maturity view', async (context) => {
  const page = await openGoals(context, { ...baseRun, goals: areas })
  await page.locator('[data-page][aria-controls="maturity"]').click()
  const maturity = page.locator('#maturity')
  const security = maturity
    .locator('.orbit-goal-maturity-area')
    .filter({ has: page.getByRole('heading', { name: 'Segurança defensiva' }) })
  assert.match(await security.innerText(), /Falta um critério de avaliação público/)
  await security.getByRole('button', { name: 'Metas da área' }).click()
  const goals = page.locator('#goals')
  assert.equal(await goals.getByLabel('Área', { exact: true }).inputValue(), 'security')
  assert.equal(await goals.locator('[data-orbit-goal-row]:visible').count(), 0)
  assert.equal(await goals.locator('[data-orbit-goal-empty]').isVisible(), false)
  await goals.getByText('Referências da área').click()
  assert.match(await goals.innerText(), /evals\/results\/demo.md/)
})

test('a missing protocol withholds the frozen target and its visual scale', () => {
  const goals = buildOrbitGoals('absent-checkout')
  const html = renderObservatory(sample, { ...baseRun, goals })
  const card = html.match(
    /<article [^>]*data-id="knowledge-exp0015-top-three"[^]*?<\/article>/u,
  )?.[0]
  assert.ok(card)
  assert.match(card, /Critério e resultado em revisão/)
  assert.doesNotMatch(card, /Critério congelado|orbit-goal-track|22 de 24|91,67%/)
})
