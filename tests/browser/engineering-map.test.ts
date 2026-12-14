import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

import { chromium } from 'playwright'

import type { Dependency } from '../../scripts/architecture.js'
import { summarizeActivity, summarizeSources } from '../../scripts/engineering/map.js'
import { renderMap } from '../../scripts/engineering/render.js'

test('change frequency counts a file once per sampled commit and never combines paths', () => {
  const { commits, counts } = summarizeActivity(
    [
      '@commit 12f',
      'src/core/session.ts',
      'src/core/session.ts',
      '@commit abf',
      'src/core/session.ts',
      'src/cli.ts',
    ].join('\r\n'),
  )
  assert.equal(commits, 2)
  assert.deepEqual(
    [...counts],
    [
      ['core/session.ts', 2],
      ['cli.ts', 1],
    ],
  )
})

test('the architecture map navigates runtime and type edges separately, filters and renders offline', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'qa-map-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  const sources = new Map<string, Dependency[]>([
    [
      'cli.ts',
      [
        { target: 'core/event.ts', kind: 'runtime', line: 3 },
        { target: 'core/event.ts', kind: 'runtime', line: 5 },
      ],
    ],
    ['modules/review.ts', [{ target: 'core/event.ts', kind: 'type', line: 6 }]],
    ['core/event.ts', []],
    ['cli.mjs', []],
  ])
  const nodes = summarizeSources(sources, new Map([['cli.ts', 2]]), {
    'src/modules/review.ts': { 'complexity:review': 15 },
  })
  assert.deepEqual(nodes[2]?.consumers, ['cli.ts'])
  assert.equal(nodes[0]?.runtime, 1)
  assert.equal(nodes[1]?.runtime, 0)
  const file = join(folder, 'report.html')
  const html = renderMap({
    nodes,
    revision: 'abc123',
    commits: 2,
    issues: [
      { code: 'cycle', file: 'cli.ts', line: 5, message: '<img src="https://example.invalid/a">' },
    ],
  })
  writeFileSync(file, html)
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 375, height: 800 }, offline: true })
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(pathToFileURL(file).href)
  assert.equal(await page.locator('img').count(), 0)
  assert.equal(await page.locator('#active').innerText(), 'modules/review.ts')
  assert.match(await page.locator('[data-panel]:visible').innerText(), /Tipo · linha 6/)
  await page.locator('[data-panel]:visible a').first().click()
  await page.waitForSelector('[data-panel="core/event.ts"]:visible', { timeout: 3000 })
  assert.equal(await page.locator('#active').innerText(), 'core/event.ts')
  await page.locator('#order').selectOption('changes')
  assert.equal(await page.locator('#files a').first().getAttribute('data-file'), 'cli.ts')
  await page.locator('#scope').selectOption('cli')
  assert.deepEqual(
    await page
      .locator('#files a:visible')
      .evaluateAll((items) => items.map((item) => item.getAttribute('data-file'))),
    ['cli.ts', 'cli.mjs'],
  )
  await page.locator('#scope').selectOption('modules')
  await page.locator('#filter').fill('review')
  assert.equal(await page.locator('#files a:visible').count(), 1)
  assert.equal(await page.evaluate(() => document.body.scrollWidth <= window.innerWidth), true)
  assert.deepEqual(errors, [])
})
