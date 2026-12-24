import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { chromium } from 'playwright'

import { assets } from '../../src/modules/axiom/design/assets.js'
import { laboratory } from '../../src/modules/axiom/lab.js'
import { serve } from '../../src/modules/axiom/server.js'
import { Workspace } from '../../src/modules/axiom/workspace.js'

async function open(delay: number) {
  const folder = mkdtempSync(join(tmpdir(), 'axiom-keyboard-'))
  const lab = await laboratory()
  const space = new Workspace(lab.profile, { demo: true, allowAssistant: false, folder, delay })
  const panel = await serve(space)
  const browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 390, height: 900 } })
  page.setDefaultTimeout(10000)
  const close = async () => {
    await browser.close()
    await panel.close()
    lab.close()
    rmSync(folder, { recursive: true, force: true })
  }
  return { space, page, url: panel.url, close }
}

test('the phone menu takes the focus and gives it back, and search accepts a leading #', async () => {
  const { page, url, close } = await open(1)
  try {
    await page.goto(url)
    await page.locator('#menu').press('Enter')
    assert.equal(await page.locator('aside nav a:focus').innerText(), 'Panorama')
    await page.keyboard.press('Escape')
    assert.equal(await page.locator('#menu:focus').getAttribute('aria-expanded'), 'false')
    await page.goto(url + '?view=activities')
    await page.getByRole('searchbox').fill('#1842')
    assert.equal(await page.locator('tbody tr:visible').count(), 1)
  } finally {
    await close()
  }
})

test('following a run keeps the focus on the same link', async () => {
  const { space, page, url, close } = await open(900)
  try {
    const id = space.launch('1842', 'local')
    const recorded = () => space.journal.read(id ?? '')?.stages.length ?? 0
    while (recorded() < 2) await page.waitForTimeout(50)
    await page.goto(url + '?view=flow&id=' + id)
    const before = await page.locator('.flow-done a').count()
    await page.locator('.flow-done a').first().focus()
    await page.locator('.flow-done a').nth(before).waitFor()
    assert.equal(await page.locator('.flow-done li:first-child a:focus').count(), 1)
  } finally {
    await close()
  }
})

test('a static file that cannot be read does not stop the panel', async () => {
  const { url, close } = await open(1)
  const file = assets.get('/favicon.svg')
  assert.ok(file)
  const read = file.read
  try {
    file.read = () => {
      throw new Error('unreadable')
    }
    assert.equal((await fetch(url + 'favicon.svg')).ok, false)
    file.read = read
    assert.equal((await fetch(url + 'favicon.svg')).ok, true)
  } finally {
    file.read = read
    await close()
  }
})
