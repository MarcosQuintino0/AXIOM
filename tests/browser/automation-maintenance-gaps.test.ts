import assert from 'node:assert/strict'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { pathToFileURL } from 'node:url'

import { chromium } from 'playwright'

import { reportProofs } from '../../src/modules/automation/maintenance/compare/index.js'
import { assessEfficacy } from '../../src/modules/automation/maintenance/efficacy/index.js'
import { planImpact } from '../../src/modules/automation/maintenance/impact/index.js'
import { buildApiMap } from '../../src/modules/automation/maintenance/map/build.js'
import { renderApiMap } from '../../src/modules/automation/maintenance/map/render.js'
import { loadMaintenance } from '../../src/modules/automation/maintenance/request.js'
import { requirement, requirements, workspace } from '../support/maintenance-fixtures.js'

async function page(t: TestContext, width: number) {
  const space = workspace(t)
  const long = 'semespaco'.repeat(30)
  const operations = [
    { id: 'cancelar', endpoint: 'POST /reservas/{id}/cancelar', clients: [] },
    { id: 'apagar', endpoint: 'DELETE /' + long, clients: [] },
  ]
  const items = [requirement({ critical: true })]
  space.save('suite/docs/requisitos.json', requirements(items, { operations }))
  const context = await loadMaintenance(space.root, space.request({}))
  const map = buildApiMap(context, {
    discovery: null,
    proofs: reportProofs(context),
    efficacy: assessEfficacy(context),
    impact: await planImpact(context),
    comparisons: {
      comparisons: 1,
      withoutRequirement: 0,
      reduced: null,
      coverage: 'complete',
    },
  })
  space.save('qa/mapa.html', renderApiMap(map))
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const tab = await browser.newPage({
    viewport: { width, height: 850 },
    offline: true,
    javaScriptEnabled: false,
  })
  tab.setDefaultTimeout(3500)
  const requests: string[] = []
  tab.on('request', (request) => {
    if (!request.url().startsWith('file:')) requests.push(request.url())
  })
  await tab.goto(pathToFileURL(join(space.root, 'qa/mapa.html')).href)
  const overflow = () =>
    tab.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  return { tab, requests, overflow }
}

for (const width of [375, 1366])
  test(`a reader follows the gap queue to the operation at ${width} px`, async (t) => {
    const { tab, requests, overflow } = await page(t, width)
    assert.equal(
      await tab.getByRole('heading', { name: 'Lacunas por prioridade' }).isVisible(),
      true,
    )
    assert.equal(await tab.getByRole('heading', { name: 'Situação das rodadas' }).count(), 1)
    const item = tab.locator('#lacunas details.queue-item').first()
    await item.locator('summary').press('Enter')
    assert.match(await item.innerText(), /risco alto \(proposto\)/u)
    assert.match(await item.innerText(), /Próximo passo:/u)
    await item.getByRole('link', { name: 'Abrir a operação' }).click()
    assert.notEqual(await tab.locator('details.operation:has(:target)').getAttribute('open'), null)
    assert.equal(await overflow(), 0)
    await tab.evaluate(() => {
      for (const block of document.querySelectorAll('details')) block.open = true
    })
    assert.equal(await overflow(), 0)
    const ids = await tab.locator('[id]').evaluateAll((nodes) => nodes.map((node) => node.id))
    assert.equal(new Set(ids).size, ids.length)
    assert.equal(await tab.locator('script, img, iframe').count(), 0)
    assert.deepEqual(requests, [])
  })
