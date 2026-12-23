import { createServer } from 'node:net'

import { type Browser, type BrowserContext, chromium, type Page } from 'playwright'

/** Browsers installed on the machine that serve the DevTools frontend. Nothing is downloaded. */
export const CHANNELS = ['chrome', 'msedge']

async function freePort(): Promise<number> {
  const server = createServer()
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  const port = typeof address === 'object' && address ? address.port : 0
  await new Promise((resolve) => server.close(resolve))
  return port
}

export interface DebuggableBrowser {
  browser: Browser
  /** Name and version, for the record. */
  name: string
  /** Origin of the debugging port, the only one allowed to connect to it. */
  origin: string
}

/** Start an installed browser, headless and with a temporary profile, that DevTools can inspect. */
export async function launchDebuggable(
  channels: readonly string[] = CHANNELS,
): Promise<DebuggableBrowser> {
  const port = await freePort()
  const origin = `http://127.0.0.1:${port}`
  const args = [
    `--remote-debugging-port=${port}`,
    '--remote-debugging-address=127.0.0.1',
    `--remote-allow-origins=${origin}`,
    // DevTools follows this language; its controls are found by their English names.
    '--lang=en-US',
  ]
  let failure = ''
  for (const channel of channels) {
    try {
      const browser = await chromium.launch({ channel, args })
      const label = channel.startsWith('msedge') ? 'Microsoft Edge' : 'Google Chrome'
      return { browser, name: `${label} ${browser.version()} (headless)`, origin }
    } catch (error) {
      failure = String((error as Error).message).split('\n')[0] ?? ''
    }
  }
  throw new Error(
    'Não consegui abrir o Google Chrome nem o Microsoft Edge instalados. Instale um deles; nada é baixado. Detalhe: ' +
      failure,
  )
}

/** Filter of the Network panel that leaves only the calls of the API. */
export function networkFilter(api: string): string {
  const [method = '', path = ''] = api.trim().split(/\s+/)
  // A regular expression keeps sub-routes out. DevTools only reads it with every slash escaped.
  const route = path
    .replace(/\/$/, '')
    .split(/\{[^}]*\}/)
    .map((part) => part.replace(/[.*+?^$()|[\]\\/{}]/g, '\\$&'))
    .join('[^/?]+')
  return `method:${method} /${route}\\/?(\\?|$)/`
}

/** The Name column shows the last part of the address only; the Path column shows all of it. */
async function showPathColumn(panel: Page): Promise<void> {
  // Path starts hidden and Initiator shown. Chrome and Edge label the menu items differently,
  // so they are found by their text.
  for (const column of [/^\s*Path\s*$/, /^\s*Initiator\s*$/]) {
    await panel.locator('th.name-column').click({ button: 'right' })
    await panel.locator('[role^="menuitem"]').filter({ hasText: column }).click()
  }
}

/** Milliseconds of a time as DevTools writes it ("822 ms", "1.14 s"), or NaN. */
function milliseconds(text: string): number {
  const [, amount = '', unit] = /^([\d.,]+)\s*(ms|s)$/.exec(text.trim()) ?? []
  if (!unit) return Number.NaN
  return Number(amount.replace(/,/g, '')) * (unit === 's' ? 1000 : 1)
}

/** True when a text of the Time column says this time, within the rounding of DevTools. */
export function sameTime(text: string, tempo: number): boolean {
  return Math.abs(milliseconds(text) - tempo) <= (text.trim().endsWith('ms') ? 1 : 10)
}

const firstTexts = (panel: Page, selector: string): Promise<string[]> =>
  panel
    .locator(selector)
    .evaluateAll((nodes) => nodes.map((node) => node.firstChild?.textContent ?? ''))

/**
 * Waits for a row with this time and for the timeline to reach it: DevTools redraws the
 * timeline later than the list, and could still show the scale of the previous visit.
 */
async function waitForTime(panel: Page, tempo: number, timeout: number): Promise<void> {
  const limit = Date.now() + timeout
  while (Date.now() < limit) {
    const rows = await firstTexts(panel, 'tr td.time-column')
    const scale = await firstTexts(panel, '.resources-divider-label')
    if (
      rows.some((text) => sameTime(text, tempo)) &&
      scale.some((text) => milliseconds(text) >= tempo * 0.8)
    )
      return
    await panel.evaluate(() => new Promise(requestAnimationFrame))
  }
  throw new Error(`O DevTools não mostrou a chamada da API com ${tempo} ms na lista`)
}

/**
 * Open the real DevTools Network panel on a page of the same browser, filtered to the API. The
 * page must already be on the origin it will visit, so no call is lost in a process change.
 */
export async function openNetworkPanel(
  { browser, origin }: DebuggableBrowser,
  target: { context: BrowserContext; page: Page },
  api: string,
  timeout: number,
) {
  const session = await target.context.newCDPSession(target.page)
  const { targetInfo } = await session.send('Target.getTargetInfo')
  await session.detach()
  const context = await browser.newContext({
    viewport: { width: 1100, height: 300 },
    colorScheme: 'dark',
  })
  const panel = await context.newPage()
  panel.setDefaultTimeout(timeout)
  const socket = `${new URL(origin).host}/devtools/page/${targetInfo.targetId}`
  await panel.goto(`${origin}/devtools/devtools_app.html?ws=${socket}&panel=network`)
  await panel.getByRole('tab', { name: 'Network', exact: true }).waitFor()
  await panel.getByRole('checkbox', { name: 'Disable cache' }).check()
  const filter = panel.getByRole('combobox', { name: 'Filter' })
  await filter.fill(networkFilter(api))
  await filter.press('Enter')
  let columnsReady = false
  return {
    /** Picture of the list, only once it shows a call with this time. */
    async capture(tempo: number): Promise<Buffer> {
      await waitForTime(panel, tempo, timeout)
      // The header menu only opens once the list has a row.
      if (!columnsReady) await showPathColumn(panel)
      columnsReady = true
      await waitForTime(panel, tempo, timeout)
      // The offer to translate DevTools can appear at any moment and would cover the panel.
      const banner = panel.locator('.infobar .close-button')
      if (await banner.count()) {
        await banner.first().click()
        // Closing it leaves the focus ring on another button.
        await panel.getByRole('tab', { name: 'Network', exact: true }).click()
      }
      await panel.locator('.infobar').first().waitFor({ state: 'hidden' })
      return panel.screenshot()
    },
  }
}
