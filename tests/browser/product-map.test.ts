import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { pathToFileURL } from 'node:url'

import { chromium } from 'playwright'

import type {
  Binding,
  Criterion,
  Delivery,
  Layer,
  Observation,
} from '../../src/contracts/product-map.js'
import { buildProductReport } from '../../src/modules/product-map/engine/index.js'
import { printProductMap, renderProductMap } from '../../src/modules/product-map/ui/index.js'

const delivery: Delivery = {
  organization: 'Loja',
  product: 'Horizonte',
  version: '4.8',
  environment: 'Laboratório',
  profile: 'Vendas',
  components: { web: '1', api: '2' },
}

function criterion(id: string, expected: string, changes: Partial<Criterion> = {}): Criterion {
  return {
    id,
    expected,
    revision: '1',
    layer: 'frontend',
    module: 'Pedidos',
    area: 'Editar pedido',
    source: 'Manual de pedidos § 4',
    authority: 'approved',
    reviewer: 'Revisor',
    mode: 'automated',
    risk: 'medium',
    ...changes,
  }
}

function binding(criterion: string, test: string, changes: Partial<Binding> = {}): Binding {
  return {
    id: test,
    criterion,
    test,
    revision: '1',
    kind: 'automated',
    status: 'reviewed',
    reviewer: 'Revisor',
    assertion: 'Compara o total salvo',
    testRevision: '1',
    ...changes,
  }
}

function observation(
  binding: string,
  run: string,
  outcome: Observation['outcome'],
  changes: Partial<Observation> = {},
): Observation {
  return { binding, run, outcome, delivery, testRevision: '1', checked: true, ...changes }
}

function salesReport() {
  return buildProductReport({
    schema: 1,
    delivery,
    criteria: [
      criterion('F1', 'Recalcular o total na edição'),
      criterion('F2', 'Retirar o desconto ao reduzir o valor'),
      criterion('F3', 'Preservar as observações'),
      criterion('F4', 'Salvar a moeda escolhida', { area: 'Novo pedido' }),
      criterion('F5', 'Confirmar regra de homônimos', {
        module: 'Clientes',
        authority: 'candidate',
        area: 'Busca',
      }),
      criterion('F6', 'Conferir atualização do telefone', {
        module: 'Clientes',
        mode: 'manual',
        area: 'Perfil',
      }),
      criterion('B1', 'Retornar o total salvo', {
        layer: 'backend',
        area: 'Consultar pedido',
        operation: 'GET /pedidos/{id}',
      }),
      criterion('B2', 'Arredondar valores monetários', {
        layer: 'backend',
        area: 'Atualizar valores',
        operation: 'PATCH /pedidos/{id}',
      }),
      criterion('B3', 'Lançar recebimento', {
        layer: 'backend',
        module: 'Financeiro',
        area: 'Receber pagamento',
        operation: 'POST /pagamentos',
      }),
    ],
    bindings: [
      binding('F1', 'UI-01'),
      binding('F2', 'UI-02'),
      binding('F4', 'UI-03'),
      binding('F4', 'UI-04'),
      binding('F6', 'MAN-01', { kind: 'manual' }),
      binding('B1', 'API-01'),
    ],
    observations: [
      observation('UI-01', 'run-1', 'passed'),
      observation('UI-01', 'run-1', 'failed', {
        testRevision: 'older',
        delivery: {
          ...delivery,
          version: '4.7',
          environment: 'Homologação',
          profile: 'Vendas antigas',
          components: { web: 'older <img src="unavailable.png">' },
        },
      }),
      observation('UI-01', 'run-without-check', 'passed', { checked: false }),
      observation('UI-02', 'run-1', 'failed'),
      observation('UI-03', 'run-1', 'passed'),
      observation('UI-04', 'run-2', 'failed'),
      observation('MAN-01', 'manual-1', 'failed'),
    ],
  })
}

async function openMap(t: TestContext, html: string, width: number) {
  const folder = mkdtempSync(join(tmpdir(), 'qa-product-map-'))
  const path = join(folder, 'mapa.html')
  writeFileSync(path, html)
  const browser = await chromium.launch()
  t.after(async () => {
    await browser.close()
    rmSync(folder, { recursive: true, force: true, maxRetries: 3 })
  })
  const page = await browser.newPage({
    viewport: { width, height: 850 },
    offline: true,
    javaScriptEnabled: false,
  })
  page.setDefaultTimeout(3500)
  const requests: string[] = []
  page.on('request', (request) => {
    if (!request.url().startsWith('file:')) requests.push(request.url())
  })
  const url = pathToFileURL(path).href
  await page.goto(url)
  return { page, url, requests, view: page.locator('.view:visible') }
}

test('the desktop map navigates between product layers and reports coverage independently from results', async (t) => {
  const report = salesReport()
  const html = renderProductMap(report, 'frontend')
  assert.equal(renderProductMap(report, 'frontend'), html)
  const { page, requests, url, view } = await openMap(t, html, 1366)
  const automation = view.getByRole('navigation', { name: 'Automação' })
  const modules = view.getByRole('navigation', { name: 'Módulos' })
  const panel = view.locator('.detail:visible')
  assert.equal(await view.count(), 1)
  assert.equal(await view.getAttribute('id'), 'frontend')
  assert.match(await view.innerText(), /Horizonte 4.8/)
  assert.match(await view.innerText(), /Loja · Laboratório · Vendas/)
  assert.equal(await view.locator('.scope-notice').count(), 0)
  await modules.getByRole('link', { name: /Pedidos/ }).click()
  assert.equal(
    await modules.getByRole('link', { name: /Pedidos/ }).getAttribute('aria-current'),
    'location',
  )
  assert.equal(await panel.locator('.pct').innerText(), '75%')
  assert.match(await panel.locator('.legend').innerText(), /1 falha · 1 instável/)
  const edit = panel.locator('.group').filter({ hasText: 'Editar pedido' })
  assert.equal(await edit.locator('.val').innerText(), '67%')
  assert.equal(await edit.getByText('Preservar as observações').isVisible(), false)
  await edit.locator('summary').first().press('Enter')
  assert.deepEqual(await edit.locator('.status').allInnerTexts(), ['Passou', 'Falhou', 'Sem teste'])
  await edit.locator('.item').first().locator('.evidence summary').press('Enter')
  const evidence = edit.locator('.evidence[open]')
  const attempts = evidence.getByRole('list', { name: 'Tentativas registradas' })
  assert.match(await evidence.innerText(), /Manual de pedidos § 4/)
  assert.equal(await attempts.getByText('run-1', { exact: true }).count(), 2)
  assert.match(
    await attempts.locator('.passed').innerText(),
    /run-1 · Passou[\s\S]*Horizonte 4.8 · Laboratório · Vendas/,
  )
  const historical = attempts.locator('.historical')
  assert.match(await historical.innerText(), /run-1 · Falhou · Histórico no mapa/)
  assert.match(await historical.innerText(), /Revisão do teste older/)
  assert.match(await historical.innerText(), /Horizonte 4.7 · Homologação · Vendas antigas/)
  assert.match(await historical.innerText(), /Componentes · web older <img src="unavailable.png">/)
  assert.match(
    await attempts.locator('.inconclusive').innerText(),
    /run-without-check · Passou · Inconclusivo no mapa\s+Efeito esperado sem verificação/,
  )
  assert.equal(await evidence.locator('img').count(), 0)
  const failed = edit.locator('.item').filter({ hasText: 'Retirar o desconto ao reduzir o valor' })
  await failed.locator('.evidence summary').press('Enter')
  assert.match(
    await failed.locator('.attempt.failed').innerText(),
    /run-1 · Falhou\s+Efeito esperado conferido/,
  )
  const create = panel.locator('.group').filter({ hasText: 'Novo pedido' })
  await create.locator('summary').first().click()
  assert.match(await create.locator('.bindings').innerText(), /UI-03\s+Passou\s+UI-04\s+Falhou/)
  const frontendOrder = new URL(page.url()).hash
  await automation.getByRole('link', { name: 'Backend' }).click()
  assert.equal(await view.getAttribute('id'), 'backend')
  assert.equal(await panel.getByRole('heading', { level: 2 }).innerText(), 'Pedidos')
  assert.equal(await panel.locator('.pct').innerText(), '50%')
  const consult = panel.locator('.group').filter({ hasText: 'Consultar pedido' })
  await consult.locator('summary').first().click()
  assert.match(await consult.innerText(), /GET \/pedidos\/\{id\}/)
  assert.deepEqual(await consult.locator('.status').allInnerTexts(), ['Não executado'])
  await page.goBack()
  assert.equal(await view.getAttribute('id'), 'frontend')
  assert.equal(new URL(page.url()).hash, frontendOrder)
  await page.goto(url + frontendOrder)
  assert.equal(await panel.getByRole('heading', { level: 2 }).innerText(), 'Pedidos')
  assert.deepEqual(requests, [])
})

test('the mobile map shows the index, pending criteria and manual failures without an automation base', async (t) => {
  const { page, requests, view } = await openMap(
    t,
    renderProductMap(salesReport(), 'frontend'),
    390,
  )
  const modules = view.getByRole('navigation', { name: 'Módulos' })
  const panel = view.locator('.detail:visible')
  const automation = view.getByRole('navigation', { name: 'Automação' })
  assert.equal(await panel.count(), 0)
  await modules.getByRole('link', { name: /Clientes/ }).click()
  assert.equal(await modules.isVisible(), false)
  assert.equal(await panel.locator('.pct').innerText(), 'Sem base')
  assert.match(await panel.locator('.legend').innerText(), /1 em revisão\s+1 falha/)
  const groups = panel.locator('.group')
  await groups.filter({ hasText: 'Busca' }).locator('summary').first().click()
  assert.equal(await panel.getByText('Confirmar regra de homônimos').isVisible(), true)
  assert.match(
    await groups.filter({ hasText: 'Busca' }).locator('.status').innerText(),
    /Em revisão/,
  )
  await groups.filter({ hasText: 'Perfil' }).locator('summary').first().click()
  assert.match(await panel.locator('.status').last().innerText(), /Falhou\s+Manual/)
  const verification = panel.locator('.verification')
  const manualCount = verification.getByText(
    'Verificação atual concluída em 1 de 1 critério aprovado.',
  )
  assert.equal(await manualCount.isVisible(), false)
  await verification.locator('summary').press('Enter')
  assert.equal(await manualCount.isVisible(), true)
  await panel.getByRole('link', { name: 'Módulos', exact: true }).click()
  assert.equal(await modules.isVisible(), true)
  await modules.getByRole('link', { name: /Clientes/ }).click()
  await automation.getByRole('link', { name: 'Backend' }).click()
  assert.equal(await view.getAttribute('id'), 'backend')
  assert.equal(await panel.count(), 0)
  assert.equal(await modules.getByRole('link', { name: /Financeiro/ }).isVisible(), true)
  for (const width of [320, 390, 820]) {
    await page.setViewportSize({ width, height: 820 })
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
  }
  assert.deepEqual(requests, [])
})

test('the empty layer and literal long labels render offline without introducing markup or overflow', async (t) => {
  const literal = '</style><img src="https://example.invalid/x"> & <script>literal</script>'
  const long = `${literal}${'pedido'.repeat(75)}`
  const item = criterion('L1', literal, {
    layer: 'backend',
    area: long,
    operation: long,
    module: long,
    source: literal,
  })
  const mapped = criterion('L2', 'Verificar rótulos extensos', {
    layer: 'backend',
    area: long,
    operation: long,
    module: long,
  })
  const longId = 'UI-456-' + 'módulo-'.repeat(14)
  const hiddenTitle = 'Nome extenso do teste ' + 'pedido '.repeat(30)
  const report = buildProductReport({
    schema: 1,
    delivery: { ...delivery, product: long },
    criteria: [item, mapped],
    bindings: [binding('L2', longId, { test: hiddenTitle })],
    observations: [],
  })
  const { page, requests, view } = await openMap(t, renderProductMap(report, 'frontend'), 320)
  assert.equal(await view.getByText('Nenhum módulo catalogado nesta camada.').isVisible(), true)
  await view.getByRole('link', { name: 'Backend' }).click()
  await view.getByRole('navigation', { name: 'Módulos' }).getByRole('link').click()
  await view.locator('.group > summary').click()
  await view.locator('.evidence > summary').first().click()
  assert.equal(await view.locator('.name').first().textContent(), literal)
  assert.equal(await view.locator('.title small').textContent(), long)
  assert.match(
    await view.locator('.evidence-body:visible').innerText(),
    /https:\/\/example.invalid\/x/,
  )
  assert.equal(await view.locator('.test.long-id .tid').innerText(), longId)
  assert.equal(await view.getByText(hiddenTitle.trim(), { exact: false }).isVisible(), false)
  await view.locator('.evidence > summary').last().click()
  assert.equal(await view.getByText(hiddenTitle.trim(), { exact: false }).isVisible(), true)
  assert.equal(await view.locator('.pct').innerText(), '50%')
  assert.equal(await page.locator('img, script, iframe').count(), 0)
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320)
  assert.deepEqual(requests, [])
})

function longReport(layer: Layer) {
  const criteria = Array.from({ length: 145 }, (_, index) =>
    criterion(
      `test-${String(index).padStart(3, '0')}`,
      `Verificar a atualização do saldo no caso ${index}`,
      { layer, module: 'Movimentações', area: 'Conferir valores', operation: 'GET /saldo' },
    ),
  )
  criteria.push(
    criterion('final', 'Verificar a última operação', {
      layer,
      module: 'Resultados',
      area: 'Exportar',
    }),
  )
  criteria.push(criterion('screen', 'Verificar a tela inicial', { module: 'Somente Frontend' }))
  return buildProductReport({ schema: 1, delivery, criteria, bindings: [], observations: [] })
}

test('the selected layer prints its index, expanded criteria and large modules across pages', async (t) => {
  const report = {
    ...longReport('backend'),
    scope: { withheld: 2, unavailable: 1, partial: 3, changed: 4 },
  }
  const html = renderProductMap(report, 'backend')
  const { page, view } = await openMap(t, html, 390)
  assert.equal(await view.getAttribute('id'), 'backend')
  const warning = view.locator('.scope-notice:visible')
  assert.match(
    await warning.innerText(),
    /2 fora do escopo · 1 indisponível · 3 parciais · 4 alterados/,
  )
  await view.locator('.explain summary').click()
  assert.match(
    await view.locator('.explain').innerText(),
    /Revisões dos componentes · api 2 · web 1/,
  )
  await view.getByRole('link', { name: 'Frontend' }).click()
  assert.equal(await view.getAttribute('id'), 'frontend')
  assert.match(await warning.innerText(), /2 fora do escopo/)
  await view.getByRole('link', { name: 'Backend' }).click()
  await view
    .getByRole('navigation', { name: 'Módulos' })
    .getByRole('link', { name: /Movimentações/ })
    .click()
  assert.match(await warning.innerText(), /2 fora do escopo/)
  assert.equal(await view.locator('.test:visible').count(), 0)
  await page.emulateMedia({ media: 'print' })
  assert.match(await warning.innerText(), /2 fora do escopo/)
  assert.equal(await view.getByRole('heading', { name: 'Como ler os números' }).isVisible(), true)
  assert.match(
    await view.locator('.print-method').innerText(),
    /Revisões dos componentes · api 2 · web 1/,
  )
  assert.match(
    await view.locator('.print-verification').first().innerText(),
    /0 de 145 critérios aprovados/,
  )
  assert.equal(
    await view.getByText('Verificar a atualização do saldo no caso 144').isVisible(),
    true,
  )
  assert.equal(await view.getByText('Verificar a última operação').isVisible(), true)
  assert.equal(await page.getByText('Verificar a tela inicial').isVisible(), false)
  const pdf = (await printProductMap(html)).toString('latin1')
  assert.match(pdf, /^%PDF-/)
  const pages = [...pdf.matchAll(/\/Type \/Page\b/g)].length
  assert.ok(pages >= 6 && pages <= 10, `Expected multiple continuation pages, got ${pages}`)
  assert.match(pdf, /\/Outlines/)
})
