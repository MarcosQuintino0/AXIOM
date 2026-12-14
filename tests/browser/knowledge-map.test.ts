import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { pathToFileURL } from 'node:url'

import { chromium } from 'playwright'

import { renderKnowledgeMap } from '../../scripts/knowledge-map/index.js'
import {
  ingestKnowledge,
  type KnowledgeItem,
  type KnowledgeScope,
  readKnowledge,
} from '../../src/context/knowledge/index.js'

const scope: KnowledgeScope = {
  organization: 'acme',
  product: 'sales',
  version: 'A & B',
  asOf: '2026-02-14',
  sources: ['manual', 'code', 'lab', 'roadmap'],
  blind: false,
}
const manual: KnowledgeItem = {
  id: 'commission',
  kind: 'rule',
  source: 'manual',
  version: scope.version,
  line: 12,
  text: 'Comissão de vendas especiais',
  origin: 'guide.md',
  validFrom: '2026-02-01',
  validTo: '2026-02-28',
  claim: { key: 'special.rate', value: '5%' },
}
const code: KnowledgeItem = {
  id: 'implementation',
  kind: 'code',
  source: 'code',
  version: scope.version,
  line: 21,
  text: 'Observed rate',
  origin: 'total.ts',
  claim: { key: 'special.rate', value: '4%' },
}
const scenario: KnowledgeItem = {
  id: 'derived',
  kind: 'test',
  source: 'lab',
  version: scope.version,
  line: 1,
  text: 'Derived exercise',
  origin: 'test.ts',
  derivedFrom: ['commission'],
}

function folder(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'qa-knowledge-map-'))
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 3 }))
  return root
}

test('a fresh map omits revoked sources and their descendants, including conflict traces', (t) => {
  const root = folder(t)
  const before = ingestKnowledge(root, scope, { items: [manual, code, scenario] })
  const issued = renderKnowledgeMap(before)
  assert.match(issued, /Comissão de vendas especiais/)
  assert.match(issued, /Derived exercise/)
  const after = ingestKnowledge(root, scope, { items: [], revoked: ['manual'] })
  const html = renderKnowledgeMap(after)
  assert.doesNotMatch(
    html,
    /Comissão de vendas especiais|Derived exercise|guide\.md|test\.ts|"value":"5%"/,
  )
  assert.match(html, /Observed rate/)
  assert.equal(after.conflicts.length, 0)
  assert.match(html, /"reason":"revoked"/)
  assert.match(issued, /invalide esta cópia/)
  const other = readKnowledge(root, { ...scope, version: 'next' })
  assert.doesNotMatch(renderKnowledgeMap(other), /Observed rate/)
})

test('the offline map preserves search while navigating conflicting claims, sources and dependencies', async (t) => {
  const root = folder(t)
  const extra = Array.from({ length: 8 }, (_, index) => ({
    ...scenario,
    id: 'scenario-' + index,
    derivedFrom: ['implementation'],
  }))
  ingestKnowledge(root, scope, { items: [manual, code, scenario, ...extra] })
  const view = ingestKnowledge(root, scope, { items: [], unavailable: ['manual'] })
  const file = join(root, 'map.html')
  writeFileSync(file, renderKnowledgeMap(view))
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({ offline: true, viewport: { width: 1280, height: 840 } })
  page.setDefaultTimeout(3500)
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('request', (request) => {
    if (!request.url().startsWith('file:')) errors.push(request.url())
  })
  await page.goto(pathToFileURL(file).href)
  assert.deepEqual(errors, [])
  assert.equal(await page.locator('h1').innerText(), scope.product)
  assert.match(await page.locator('.overview').innerText(), /14\/02\/2026/)
  assert.match(await page.locator('main > .warning').innerText(), /2/)
  assert.equal(await page.locator('#results button').count(), 8)
  await page.locator('#next').click()
  assert.equal(await page.locator('#results button').count(), 3)
  assert.equal(await page.locator('#next').isDisabled(), true)
  const search = page.getByRole('searchbox')
  await search.fill('COMISSAO especiais')
  assert.equal(await page.locator('#results button').count(), 1)
  const title = page.locator('h2')
  const detail = page.locator('#detail')
  assert.equal(await title.textContent(), manual.id)
  assert.match(await detail.innerText(), /guide.md · linha 12/)
  assert.match(await detail.innerText(), /A & B/)
  assert.match(await detail.innerText(), /28\/02\/2026/)
  await detail.locator('summary').click()
  assert.equal(
    await detail.locator('code').innerText(),
    view.items.find((item) => item.id === manual.id)?.digest,
  )
  await detail.getByText('Comparar valores em conflito').click()
  assert.equal(await title.textContent(), 'special.rate')
  assert.match(await detail.innerText(), /5% · manual · Defasado/)
  assert.match(await detail.innerText(), /4% · code/)
  await detail.getByText('implementation', { exact: true }).click()
  assert.equal(await title.textContent(), code.id)
  await detail.locator('.back').click()
  await detail.locator('.back').click()
  assert.equal(await search.inputValue(), 'COMISSAO especiais')
  assert.equal(await title.textContent(), manual.id)
  await detail.getByText('derived', { exact: true }).click()
  assert.match(await detail.innerText(), /Deriva de/)
  assert.match(await detail.innerText(), /Conteúdo defasado/)
  await detail.getByText('commission', { exact: true }).click()
  await detail.getByText('manual', { exact: true }).click()
  assert.equal(await title.textContent(), manual.source)
  await detail.getByText('Fonte indisponível', { exact: true }).click()
  assert.match(await page.locator('nav [aria-pressed=true]').innerText(), /Lacunas/)
  await search.fill('roadmap')
  assert.match(await detail.innerText(), /Sem registros nesta visão/)
  await search.fill('nothing matches')
  assert.equal(await title.innerText(), 'Nenhum resultado')
  await page.locator('#clear').click()
  assert.equal(await page.locator('#results button').count(), 2)

  const literal = '</script><img src="unavailable.png"> & "quoted"'
  const long = 'long'.repeat(100)
  const current = view.items.map((item) => ({ ...item, text: literal + long, origin: literal }))
  const hostile = {
    ...view,
    version: literal,
    product: literal,
    items: current,
    internal: 'excluded-metadata',
  }
  const html = renderKnowledgeMap(hostile)
  assert.doesNotMatch(html, /<img|excluded-metadata/)
  const second = join(root, 'literal.html')
  writeFileSync(second, html)
  await page.goto(pathToFileURL(second).href)
  assert.equal(await page.locator('h1').innerText(), literal)
  assert.equal(await detail.locator('.excerpt').textContent(), literal + long)
  assert.equal(await page.locator('img').count(), 0)
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 790 })
    await page.locator('#results button').first().click()
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
    assert.equal(
      await title.evaluate((node) => node.getBoundingClientRect().top < innerHeight),
      true,
    )
    await detail.locator('.return').click()
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'search')
  }
  writeFileSync(file, renderKnowledgeMap(readKnowledge(root, { ...scope, sources: [] })))
  await page.goto(pathToFileURL(file).href)
  assert.equal(await title.innerText(), 'Seção sem registros')
  assert.equal(await page.locator('#results button').count(), 0)
  assert.deepEqual(errors, [])
})

test('a reviewed proposition is displayed alongside its refutation even when opened offline', async (t) => {
  const root = folder(t)
  const prior = ingestKnowledge(root, scope, { items: [manual] })
  const decision: KnowledgeItem = {
    id: 'initial-assumption',
    source: 'lab',
    kind: 'decision',
    version: scope.version,
    derivedFrom: [manual.id],
    origin: 'findings.md',
    line: 9,
    text: 'A different rate applies',
    validFrom: scope.asOf,
    validTo: '2026-02-28',
    review: {
      organization: scope.organization,
      product: scope.product,
      reviewedOn: scope.asOf,
      revision: prior.revision,
      author: 'writer',
      reviewer: 'reader',
      verdict: 'refuted',
      reason: 'The exception does not apply',
      references: prior.items.map(({ id, digest }) => ({ id, digest })),
    },
  }
  const file = join(root, 'decision.html')
  const view = ingestKnowledge(root, scope, { items: [decision] })
  writeFileSync(file, renderKnowledgeMap(view))
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({ offline: true, viewport: { width: 390, height: 830 } })
  await page.goto(pathToFileURL(file).href)
  await page.getByRole('searchbox').fill('initial-assumption')
  const details = await page.locator('#detail').innerText()
  assert.match(details, /A different rate applies/)
  assert.match(details, /Refutado/)
  assert.match(details, /The exception does not apply/)
  assert.match(details, /reader/)
})
