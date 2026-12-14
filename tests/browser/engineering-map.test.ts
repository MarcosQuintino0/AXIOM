import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { pathToFileURL } from 'node:url'

import { chromium } from 'playwright'

import type { Dependency } from '../../scripts/architecture.js'
import { summarizeActivity, summarizeSources } from '../../scripts/engineering/map.js'
import { priorityFor } from '../../scripts/engineering/priority.js'
import { renderMap } from '../../scripts/engineering/render.js'
import { present } from '../support/fixtures.js'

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

async function openMap(t: TestContext, html: string) {
  const folder = mkdtempSync(join(tmpdir(), 'qa-map-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  const file = join(folder, 'report.html')
  writeFileSync(file, html)
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 375, height: 800 }, offline: true })
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(pathToFileURL(file).href)
  return { page, errors }
}

test('the architecture map navigates runtime and type edges separately, filters and renders offline', async (t) => {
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
  const html = renderMap({
    nodes,
    revision: 'abc123',
    commits: 2,
    issues: [
      { code: 'cycle', file: 'cli.ts', line: 5, message: '<img src="https://example.invalid/a">' },
    ],
  })
  const { page, errors } = await openMap(t, html)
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

function evidenceNodes() {
  const nodes = summarizeSources(
    new Map<string, Dependency[]>([
      ['cli.ts', [{ target: 'core/task.ts', kind: 'runtime', line: 2 }]],
      ['core/task.ts', []],
    ]),
    new Map(),
    {},
  )
  const cli = present(nodes[0])
  const core = present(nodes[1])
  const inputs = {
    facts: { lines: 50, complexity: 4, cliLogic: [], declaredTypes: null },
    commits: 10,
    coverage: null,
  }
  cli.priority = priorityFor(cli, {
    ...inputs,
    review: null,
    delta: { imports: 1, consumers: 0, added: [core.path], removed: [] },
  })
  core.priority = priorityFor(core, {
    ...inputs,
    review: {
      importance: 'high',
      effort: 'small',
      reason: 'Task <img src="a">',
      confirmed: [{ id: 'known-regression', source: 'tests/unit/case.test.ts' }],
    },
    delta: { imports: 0, consumers: 0, added: [], removed: [] },
  })
  return nodes
}

function evidencePage() {
  return renderMap({
    nodes: evidenceNodes(),
    revision: 'abc123',
    base: 'a'.repeat(40),
    previousEdges: 0,
    commits: 10,
    issues: [],
    advisories: [{ file: 'cli.ts', line: 2, code: 'cli-logic', message: 'Review aggregation' }],
    policy: {
      rules: [
        {
          name: 'cli',
          allows: ['core'],
          reason: 'Delegation',
          decision: 'docs/engenharia/mapa-dependencias.md',
        },
      ],
      changes: ['cli'],
    },
  })
}

test('priority, growth and policy evidence remain navigable on small screens offline', async (t) => {
  const { page, errors } = await openMap(t, evidencePage())
  const active = page.locator('[data-panel]:visible')
  assert.equal(await page.locator('img').count(), 0)
  assert.match(await page.locator('.comparison').innerText(), /\+1 relação/)
  assert.equal(await page.locator('#active').innerText(), 'core/task.ts')
  assert.match(await active.innerText(), /known-regression/)
  assert.match(await active.innerText(), /Dados ausentes · cobertura/)
  await page.locator('#order').selectOption('growth')
  assert.equal(await page.locator('#files a').first().getAttribute('data-file'), 'cli.ts')
  await page.locator('details summary').first().click()
  await page.locator('details a').click()
  await page.waitForSelector('[data-panel="cli.ts"]:visible', { timeout: 3000 })
  assert.match(await active.innerText(), /dependências \+1/)
  assert.match(await active.innerText(), /\+ core\/task.ts/)
  await page.locator('details summary').last().click()
  assert.match(
    await page.locator('details').last().innerText(),
    /Decisões novas ou alteradas · cli/,
  )
  assert.equal(await page.evaluate(() => document.body.scrollWidth <= window.innerWidth), true)
  assert.deepEqual(errors, [])
})
