import assert from 'node:assert/strict'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { pathToFileURL } from 'node:url'

import { chromium, type Page } from 'playwright'

import { reportProofs } from '../../src/modules/automation/maintenance/compare/index.js'
import { assessEfficacy } from '../../src/modules/automation/maintenance/efficacy/index.js'
import { planImpact } from '../../src/modules/automation/maintenance/impact/index.js'
import { buildApiMap } from '../../src/modules/automation/maintenance/map/build.js'
import type { ApiMap, CellStatus } from '../../src/modules/automation/maintenance/map/model.js'
import { renderApiMap } from '../../src/modules/automation/maintenance/map/render.js'
import { loadMaintenance } from '../../src/modules/automation/maintenance/request.js'
import { requirement, requirements, workspace } from '../support/maintenance-fixtures.js'
import { variant, withOperations as groupedMap } from '../support/maintenance-overview.js'

type Rgba = [number, number, number, number]

const LONG = 'semespaco'.repeat(30)
const LIGHT_PAGE: Rgba = [245, 247, 250, 1]
const DARK_PAGE: Rgba = [16, 19, 28, 1]

function withOperations(base: ApiMap, operations: ApiMap['operations']) {
  return groupedMap(base, operations, 'Tipo ' + LONG)
}

async function builtMap(t: TestContext) {
  const space = workspace(t)
  const items = [requirement({ critical: true, condition: 'condicao ' + LONG, field: LONG })]
  space.save('suite/docs/requisitos.json', requirements(items))
  const context = await loadMaintenance(space.root, space.request())
  return buildApiMap(context, {
    discovery: null,
    proofs: reportProofs(context),
    efficacy: assessEfficacy(context),
    impact: await planImpact(context),
    comparisons: { comparisons: 1, withoutRequirement: 0, reduced: null, coverage: 'complete' },
  })
}

/** Long labels, every cell and proof state, many modules and one blocker. */
function crowded(base: ApiMap) {
  const statuses: CellStatus[] = [
    'proven',
    'failed',
    'doubtful',
    'gap',
    'declared',
    'not-applicable',
    'recommended',
    'not-assessed',
  ]
  const nodes = [
    variant(base, 'op-a', 'POST /reservas/{id}/cancelar', ['failed', 'proven'], statuses),
    variant(base, 'op-b', 'DELETE /' + LONG, ['doubtful', 'missing', 'not-executed'], ['gap']),
    ...Array.from({ length: 8 }, (_, position) =>
      variant(base, 'op-m' + position, `GET /modulo${position}`, ['proven'], ['proven']),
    ),
  ]
  const map = withOperations(base, nodes)
  map.project = 'projeto' + LONG
  map.findings = [{ severity: 'blocker', code: 'lost-proof', message: 'bloqueio ' + LONG }]
  map.status = 'blocked'
  return map
}

async function open(t: TestContext, map: ApiMap, width = 1440) {
  const space = workspace(t)
  space.save('qa/mapa.html', renderApiMap(map))
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const tab = await browser.newPage({
    viewport: { width, height: 900 },
    offline: true,
    javaScriptEnabled: false,
    colorScheme: 'light',
  })
  tab.setDefaultTimeout(3500)
  const requests: string[] = []
  tab.on('request', (request) => {
    if (!request.url().startsWith('file:')) requests.push(request.url())
  })
  await tab.goto(pathToFileURL(join(space.root, 'qa/mapa.html')).href)
  return { tab, requests }
}

const openEverything = (tab: Page) =>
  tab.evaluate(() => {
    for (const block of document.querySelectorAll('details')) block.open = true
  })

const overflow = (tab: Page) =>
  tab.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)

/** Computed colours come as rgb(), rgba() or color(srgb r g b / a). */
function colour(value: string): Rgba {
  const srgb = value.startsWith('color(srgb ')
  assert.ok(srgb || /^rgba?\(/u.test(value), 'colour format not handled: ' + value)
  const body = value.slice(srgb ? 'color(srgb '.length : value.indexOf('(') + 1, -1)
  const parts = body.split(/[\s,/]+/u).filter(Boolean)
  const [red = 0, green = 0, blue = 0, alpha = 1] = parts.map(Number)
  const scale = srgb ? 255 : 1
  return [red * scale, green * scale, blue * scale, alpha]
}

function over(top: Rgba, bottom: Rgba): Rgba {
  const mix = (index: 0 | 1 | 2) => top[index] * top[3] + bottom[index] * (1 - top[3])
  return [mix(0), mix(1), mix(2), 1]
}

function luminance([red, green, blue]: Rgba) {
  const [r = 0, g = 0, b = 0] = [red, green, blue].map((channel) => {
    const part = channel / 255
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function ratio(left: Rgba, right: Rgba) {
  const [high = 0, low = 0] = [luminance(left), luminance(right)].sort((a, b) => b - a)
  return (high + 0.05) / (low + 0.05)
}

async function pageColour(tab: Page): Promise<Rgba> {
  const values = await tab.evaluate(() =>
    [document.body, document.documentElement].map((node) => getComputedStyle(node).backgroundColor),
  )
  const found = values.map(colour).find((value) => value[3] > 0)
  assert.ok(found, 'page background')
  return found
}

/** Lowest contrast of the visible own text of every element that matches the selector. */
async function assertContrast(tab: Page, selector: string, theme: string) {
  const samples = await tab.locator(selector).evaluateAll((nodes) =>
    nodes
      .filter(
        (node) =>
          [...node.childNodes].some((child) => child.nodeType === 3 && child.textContent?.trim()) &&
          !node.closest('[aria-hidden="true"], .sr, .sr-only, .skip') &&
          node.checkVisibility({ checkVisibilityCSS: true }),
      )
      .map((node) => {
        const layers: { colour: string; image: string }[] = []
        for (let at: Element | null = node; at; at = at.parentElement) {
          const look = getComputedStyle(at)
          layers.unshift({ colour: look.backgroundColor, image: look.backgroundImage })
        }
        return { text: node.textContent ?? '', colour: getComputedStyle(node).color, layers }
      }),
  )
  assert.ok(samples.length, `${theme}: nothing visible for ${selector}`)
  for (const sample of samples) {
    let grounds: Rgba[] = [[255, 255, 255, 1]]
    for (const layer of sample.layers) {
      const fill = colour(layer.colour)
      grounds = grounds.map((ground) => over(fill, ground))
      const stops = layer.image.match(/(?:rgba?|color)\([^()]*\)/gu)
      if (stops)
        grounds = stops.flatMap((stop) => grounds.map((ground) => over(colour(stop), ground)))
    }
    const text = colour(sample.colour)
    const lowest = Math.min(...grounds.map((ground) => ratio(over(text, ground), ground)))
    assert.ok(lowest >= 4.5, `${theme} ${selector} "${sample.text.slice(0, 40)}": ${lowest}`)
  }
}

for (const width of [320, 375, 1024, 1440])
  test(`long labels never scroll the page sideways at ${width} px`, async (t) => {
    const { tab, requests } = await open(t, crowded(await builtMap(t)), width)
    assert.equal(await overflow(tab), 0, 'closed')
    await openEverything(tab)
    assert.equal(await overflow(tab), 0, 'every details open')
    assert.equal(await tab.locator('script, img, iframe').count(), 0)
    const ids = await tab.locator('[id]').evaluateAll((nodes) => nodes.map((node) => node.id))
    assert.equal(new Set(ids).size, ids.length)
    assert.deepEqual(requests, [])
  })

test('the theme follows the system until the reader chooses with the keyboard', async (t) => {
  const { tab, requests } = await open(t, crowded(await builtMap(t)))
  const focused = () => tab.evaluate(() => document.activeElement?.id ?? '')
  assert.deepEqual(await pageColour(tab), LIGHT_PAGE)
  await tab.emulateMedia({ colorScheme: 'dark' })
  assert.deepEqual(await pageColour(tab), DARK_PAGE)
  for (let step = 0; step < 20 && !(await focused()).startsWith('tema-'); step += 1)
    await tab.keyboard.press('Tab')
  assert.equal(await focused(), 'tema-sistema', 'theme choice reachable with Tab')
  await tab.keyboard.press('ArrowRight')
  assert.equal(await tab.locator('#tema-claro').isChecked(), true)
  assert.deepEqual(await pageColour(tab), LIGHT_PAGE, 'light wins over a dark system')
  await tab.emulateMedia({ colorScheme: 'light' })
  await tab.keyboard.press('ArrowRight')
  assert.equal(await tab.locator('#tema-escuro').isChecked(), true)
  assert.deepEqual(await pageColour(tab), DARK_PAGE, 'dark wins over a light system')
  await tab.emulateMedia({ media: 'print' })
  assert.ok(luminance(await pageColour(tab)) > 0.85, 'print stays light')
  for (const nav of ['nav[aria-label="Principal"]', 'nav#secoes'])
    assert.equal(await tab.locator(nav).isVisible(), false, nav + ' hidden in print')
  await openEverything(tab)
  await assertContrast(tab, 'h1, .panel h2, .muted, .chip, .module *, .panel.highlight *', 'print')
  assert.deepEqual(requests, [])
})

for (const theme of ['light', 'dark'] as const)
  test(`text keeps a readable contrast in the ${theme} theme`, async (t) => {
    const base = await builtMap(t)
    const proven = withOperations(base, [
      variant(base, 'op-a', 'POST /reservas/{id}/cancelar', ['proven'], ['proven']),
    ])
    for (const [map, extra] of [
      [crowded(base), '.chip'],
      [proven, '.panel.highlight .note.good, .panel.highlight .note.good *'],
    ] as const) {
      const { tab } = await open(t, map)
      await tab.emulateMedia({ colorScheme: theme })
      await openEverything(tab)
      for (const selector of [
        'h1, .panel h2, main p, main dd, main li, main td',
        '.muted',
        '.panel.highlight, .panel.highlight *',
        extra,
      ])
        await assertContrast(tab, selector, theme)
    }
  })

test('a keyboard reader sees the focused matrix cell and opens its operation', async (t) => {
  const { tab, requests } = await open(t, crowded(await builtMap(t)))
  const region = tab.getByRole('region', { name: 'Matriz de famílias por operação' })
  await region.focus()
  const cell = tab.locator('a.cell:focus')
  for (let step = 0; step < 6 && !(await cell.count()); step += 1) await tab.keyboard.press('Tab')
  assert.equal(await cell.count(), 1, 'a cell receives keyboard focus')
  const outline = await cell.evaluate((node) => {
    const look = getComputedStyle(node)
    return { style: look.outlineStyle, width: look.outlineWidth, colour: look.outlineColor }
  })
  assert.notEqual(outline.style, 'none')
  assert.ok(Number.parseFloat(outline.width) >= 1, 'outline width ' + outline.width)
  assert.ok(colour(outline.colour)[3] > 0, 'outline colour')
  const target = await cell.getAttribute('href')
  assert.match(target ?? '', /^#op-/u)
  await tab.keyboard.press('Enter')
  const operation = tab.locator(`details.operation:has(${target})`)
  assert.notEqual(await operation.getAttribute('open'), null)
  assert.deepEqual(requests, [])
})

test('module bars share one scale', async (t) => {
  const base = await builtMap(t)
  const proven = (total: number) => Array.from({ length: total }, (): CellStatus => 'proven')
  const map = withOperations(base, [
    variant(base, 'op-a', 'GET /maior', ['proven'], proven(20)),
    variant(base, 'op-b', 'GET /menor', ['proven'], proven(10)),
  ])
  const { tab } = await open(t, map)
  const width = async (name: string) => {
    const bar = tab.locator('a.module', { hasText: name }).locator('.seg.proven')
    const box = await bar.boundingBox()
    assert.ok(box, 'bar of ' + name)
    return box.width
  }
  const factor = (await width('maior')) / (await width('menor'))
  assert.ok(factor > 1.7 && factor < 2.3, 'twice the cells, about twice the bar: ' + factor)
})
