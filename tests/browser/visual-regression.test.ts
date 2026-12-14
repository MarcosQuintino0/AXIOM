import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

import { chromium, type Page } from 'playwright'

import { renderObservatory } from '../../scripts/observatory/view/index.js'
import { dashboard } from '../../src/modules/dashboard.js'
import { guidePage } from '../../src/modules/guide/render.js'
import { runFixture } from '../support/fixtures.js'

const date = '2026-12-14T12:00:00.000Z'
const guide = guidePage(
  { id: 'sample', version: '1', closed: date, limitations: [] },
  {
    id: 'F1',
    run: 'E1',
    title: 'Total',
    state: 'Observed',
    source: 'Cart rule',
    steps: 'Open the cart',
    expected: '18',
    observed: '20',
    impact: 'Overcharge',
    alternative: 'Expired offer',
    guide: {
      channel: 'Tela',
      database: { status: 'not-linked' },
      rule: undefined,
      control: undefined,
      setup: undefined,
      severity: 'alta',
      steps: [
        {
          kind: 'button',
          title: 'Cart',
          target: 'Open',
          instruction: 'Open the cart',
          expected: '18',
          fields: [],
        },
      ],
    },
  },
)
const skills = renderObservatory({
  revision: 'sample',
  generatedAt: date,
  engineering: [],
  skills: [
    {
      name: 'qa-example',
      category: 'QA',
      purpose: 'Check totals',
      metric: 'Cases',
      limits: ['Local'],
      missingInput: 'Ask for data',
      tools: ['browser'],
      cases: [],
      checks: [{ name: 'Contract', passed: true, detail: 'Valid' }],
      series: [],
    },
  ],
})

interface Baseline {
  name: string
  html: string
  grid: string
  desktopWidth: number
  mobileWidth: number
  desktopColumns: number
  mobileColumns: number
  patch: string
  rgb: number[]
  control: string
}

function baselines(folder: string): Baseline[] {
  const ctx = runFixture({
    dir: folder,
    mission: { environment: 'lab', authorized: true, prompt: 'Cart' },
  })
  return [
    {
      name: 'guide',
      html: guide,
      grid: '.guide',
      desktopWidth: 1160,
      mobileWidth: 363,
      desktopColumns: 2,
      mobileColumns: 1,
      patch: '.facts',
      rgb: [21, 30, 50],
      control: '.visual .target',
    },
    {
      name: 'skills',
      html: skills,
      grid: '.stats',
      desktopWidth: 1190,
      mobileWidth: 367,
      desktopColumns: 4,
      mobileColumns: 2,
      patch: '.stats > div',
      rgb: [17, 23, 32],
      control: '[data-row]',
    },
    {
      name: 'session',
      html: dashboard(ctx),
      grid: '.grid',
      desktopWidth: 1040,
      mobileWidth: 359,
      desktopColumns: 4,
      mobileColumns: 1,
      patch: '.grid > article',
      rgb: [19, 30, 47],
      control: 'progress',
    },
  ]
}

// Decode the painted PNG, including filters and overlays. Avoid font-dependent glyph matching.
async function paintedFraction(page: Page, baseline: Baseline) {
  const bytes = await page
    .locator(baseline.patch)
    .first()
    .screenshot({ animations: 'disabled', scale: 'css' })
  return page.evaluate(
    async ({ png, rgb }) => {
      const binary = Uint8Array.from(atob(png), (char) => char.charCodeAt(0))
      const image = await createImageBitmap(new Blob([binary], { type: 'image/png' }))
      const canvas = new OffscreenCanvas(image.width, image.height)
      const context = canvas.getContext('2d')
      if (!context) throw new Error('Canvas unavailable')
      context.drawImage(image, 0, 0)
      image.close()
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data
      let matches = 0
      for (let index = 0; index < pixels.length; index += 4) {
        if (rgb.every((color, channel) => Math.abs((pixels[index + channel] ?? -1) - color) <= 4))
          matches++
      }
      return (4 * matches) / pixels.length
    },
    { png: bytes.toString('base64'), rgb: baseline.rgb },
  )
}

async function verify(page: Page, baseline: Baseline, mobile: boolean) {
  const layout = await page.locator(baseline.grid).evaluate((grid) => {
    const cells = Array.from(grid.children, (child) => child.getBoundingClientRect())
    return {
      width: grid.getBoundingClientRect().width,
      columns: cells.filter((cell) => Math.abs(cell.y - (cells[0]?.y ?? 0)) < 2).length,
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      visible: cells.every((cell) => cell.width >= 100 && cell.height >= 50),
    }
  })
  const width = mobile ? baseline.mobileWidth : baseline.desktopWidth
  assert.ok(Math.abs(layout.width - width) <= 5, baseline.name + ' grid width: ' + layout.width)
  assert.equal(
    layout.columns,
    mobile ? baseline.mobileColumns : baseline.desktopColumns,
    baseline.name + ' columns',
  )
  assert.ok(layout.visible, baseline.name + ' collapsed cell')
  assert.ok(layout.overflow <= 1, baseline.name + ' horizontal overflow')
  assert.ok(
    await page.locator(baseline.control).first().isVisible(),
    baseline.name + ' hidden control',
  )
  const fraction = await paintedFraction(page, baseline)
  assert.ok(fraction >= 0.6, baseline.name + ' painted surface: ' + fraction)
}

test('desktop and mobile preserve guide, skill and session geometry, visibility and painted surfaces', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'qa-visual-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  const browser = await chromium.launch()
  t.after(() => browser.close())
  for (const baseline of baselines(folder)) {
    const file = join(folder, baseline.name + '.html')
    writeFileSync(file, baseline.html)
    for (const mobile of [false, true]) {
      const page = await browser.newPage({
        viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 },
        offline: true,
        isMobile: mobile,
        hasTouch: mobile,
        colorScheme: 'light',
        deviceScaleFactor: 1,
      })
      page.setDefaultTimeout(4000)
      await page.goto(pathToFileURL(file).href)
      await page.evaluate(async () => {
        await document.fonts.ready
      })
      await verify(page, baseline, mobile)
      const paint = await page.addStyleTag({
        content: baseline.patch + '{filter:brightness(0)!important}',
      })
      await assert.rejects(verify(page, baseline, mobile), /painted surface/)
      await paint.evaluate((element) => element.parentNode?.removeChild(element))
      const hide = await page.addStyleTag({
        content: baseline.control + '{visibility:hidden!important}',
      })
      await assert.rejects(verify(page, baseline, mobile), /hidden control/)
      await hide.evaluate((element) => element.parentNode?.removeChild(element))
      await page.addStyleTag({ content: baseline.grid + '{width:70%!important}' })
      await assert.rejects(verify(page, baseline, mobile), /grid width/)
      await page.close()
    }
  }
})
