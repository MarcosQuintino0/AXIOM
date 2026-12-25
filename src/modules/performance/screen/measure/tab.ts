import type { Page } from 'playwright'
import type { Page as PuppeteerPage } from 'puppeteer-core'

import { enter } from '../capture.js'
import { type CdpGuard, guardBrowser } from '../cdp-guard.js'
import { CHANNELS, type DebuggableBrowser, launchDebuggable } from '../devtools.js'
import type { ScreenEnvironment } from '../environment.js'
import type { Targets } from '../origins.js'
import type { Step } from '../script.js'
import { readyScript } from './ready.js'

/** Where the screen is, how to sign in and what tells that the data arrived. */
export interface TabInput {
  environment: ScreenEnvironment
  /** Address of the local backend, when it is a separate one. */
  api?: string
  steps: Step[]
  ready: string
  timeoutMs: number
}

/** One logged-in tab of one disposable Chrome, shared by Playwright and Puppeteer. */
export interface Tab {
  chrome: DebuggableBrowser
  guard: CdpGuard
  page: Page
  /** The same tab, seen by Puppeteer, which is what Lighthouse drives. */
  lighthousePage: PuppeteerPage
  close: () => Promise<void>
}

async function sameTab(chrome: DebuggableBrowser, page: Page) {
  const session = await page.context().newCDPSession(page)
  const { targetInfo } = await session.send('Target.getTargetInfo')
  await session.detach()
  // Loaded only here: the other commands of the CLI must not pay for it.
  const { default: puppeteer } = await import('puppeteer-core')
  const browser = await puppeteer.connect({ browserURL: chrome.origin, defaultViewport: null })
  const target = await browser.waitForTarget(
    async (candidate) => {
      if (candidate.type() !== 'page') return false
      const probe = await candidate.createCDPSession()
      const info = await probe.send('Target.getTargetInfo')
      await probe.detach()
      return info.targetInfo.targetId === targetInfo.targetId
    },
    { timeout: 15_000 },
  )
  return { browser, page: (await target.page())! }
}

async function openPage(chrome: DebuggableBrowser, input: TabInput, guard: CdpGuard) {
  const context = await chrome.browser.newContext({
    viewport: null,
    locale: 'pt-BR',
    serviceWorkers: 'block',
  })
  context.setDefaultTimeout(input.timeoutMs)
  // A routed socket that is never connected looks open to the page and sends nothing.
  await context.routeWebSocket(/.*/, (socket) => {
    guard.blocked.add('WebSocket ' + new URL(socket.url()).pathname)
  })
  await context.addInitScript({ content: readyScript(input.ready) })
  return context.newPage()
}

/** A selector the page cannot read would end as "data never ready" without saying why. */
async function assertCssSelector(page: Page, selector: string): Promise<void> {
  const valid = await page.evaluate((text) => {
    try {
      document.querySelector(text)
      return true
    } catch {
      return false
    }
  }, selector)
  if (!valid) throw new Error('medir-tela precisa de "pronto" como seletor CSS: ' + selector)
}

/** Start a guarded Chrome, sign in once and hand the same tab to Lighthouse. */
export async function openTab(input: TabInput): Promise<Tab> {
  const chrome = await launchDebuggable(CHANNELS, true)
  try {
    const targets: Targets = { ...input.environment, ...(input.api ? { api: input.api } : {}) }
    const guard = await guardBrowser(await chrome.browser.newBrowserCDPSession(), targets)
    const page = await openPage(chrome, input, guard)
    await enter(page, input)
    // The last login step may still be on its way when the next navigation starts.
    await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => undefined)
    await assertCssSelector(page, input.ready)
    const pup = await sameTab(chrome, page)
    return {
      chrome,
      guard,
      page,
      lighthousePage: pup.page,
      async close() {
        await pup.browser.disconnect()
        await chrome.browser.close()
      },
    }
  } catch (error) {
    await chrome.browser.close()
    throw error
  }
}
