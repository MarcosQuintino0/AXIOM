import { createServer } from 'node:net'

import { type Browser, type BrowserContext, chromium, type Page } from 'playwright'

import { findTimeMark, type Mark } from './mark.js'
import { networkFilter } from './match.js'
import { milliseconds, sameTime } from './time.js'

export { sameTime }

/** Browsers installed on the machine that serve the DevTools frontend. Nothing is downloaded. */
export const CHANNELS = ['chrome', 'msedge']

const LOOPBACK_ONLY =
  '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE *.localhost, EXCLUDE 127.*, EXCLUDE ::1'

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
  loopbackOnly = false,
): Promise<DebuggableBrowser> {
  const port = await freePort()
  const origin = `http://127.0.0.1:${port}`
  const args = [
    `--remote-debugging-port=${port}`,
    '--remote-debugging-address=127.0.0.1',
    `--remote-allow-origins=${origin}`,
    // DevTools follows this language; its controls are found by their English names.
    '--lang=en-US',
    // A shared worker is outside interception, so none is allowed.
    '--disable-shared-workers',
    // Redirects are not intercepted: on a local screen no other host even resolves.
    ...(loopbackOnly ? [LOOPBACK_ONLY] : []),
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

/** The Name column shows the last part of the address only; the Path column shows all of it. */
async function showPathColumn(panel: Page): Promise<void> {
  // Path starts hidden and Initiator shown. Chrome and Edge label the menu items differently,
  // so they are found by their text.
  for (const column of [/^\s*Path\s*$/, /^\s*Initiator\s*$/]) {
    await panel.locator('th.name-column').click({ button: 'right' })
    await panel.locator('[role^="menuitem"]').filter({ hasText: column }).click()
  }
  // The header changes before the rows do: a picture in between has every value out of place.
  await panel.locator('td.initiator-column').first().waitFor({ state: 'hidden' })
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

/** The offer to translate DevTools can appear at any moment and would cover the panel. */
async function dismissTranslation(panel: Page): Promise<void> {
  const banner = panel.locator('.infobar .close-button')
  if (await banner.count()) {
    await banner.first().click()
    // Closing it leaves the focus ring on another button.
    await panel.getByRole('tab', { name: 'Network', exact: true }).click()
  }
  await panel.locator('.infobar').first().waitFor({ state: 'hidden' })
}

/**
 * Open the real DevTools Network panel on a page of the same browser, filtered to the API. The
 * page must already be on the origin it will visit, so no call is lost in a process change.
 */
export async function openNetworkPanel(
  { browser, origin }: DebuggableBrowser,
  target: { context: BrowserContext; page: Page },
  api: { rule: string; prefix: string },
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
  await filter.fill(networkFilter(api.rule, api.prefix))
  await filter.press('Enter')
  let columnsReady = false
  return {
    /** Picture of the list, once it shows the time of this call, and where that time is written. */
    async capture(call: {
      url: string
      tempo_ms: number
    }): Promise<{ rede: Buffer; marca: Mark | null }> {
      const tempo = call.tempo_ms
      await waitForTime(panel, tempo, timeout)
      // The header menu only opens once the list has a row.
      if (!columnsReady) await showPathColumn(panel)
      columnsReady = true
      await waitForTime(panel, tempo, timeout)
      await dismissTranslation(panel)
      // The list can still move; a mark is only kept when it did not change around the picture.
      const before = await findTimeMark(panel, call)
      const rede = await panel.screenshot()
      const after = await findTimeMark(panel, call)
      return { rede, marca: JSON.stringify(before) === JSON.stringify(after) ? before : null }
    },
  }
}
