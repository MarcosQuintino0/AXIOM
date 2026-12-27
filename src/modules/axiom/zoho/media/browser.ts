import { setTimeout as sleep } from 'node:timers/promises'

import type { Browser, BrowserContext, LaunchOptions, Page } from 'playwright'

import {
  itemPath,
  itemUrl,
  type Limits,
  LoginRequired,
  type MediaTarget,
  zohoHost,
} from './model.js'
import type { MediaSession } from './session.js'

/** Start a browser. Tests replace it. */
export type Launch = (options: LaunchOptions) => Promise<Browser>

/** Item being read, with the bounds and the cancellation of the operation. */
export interface Visit {
  target: MediaTarget
  limits: Limits
  signal: AbortSignal
}

// A valid session may pass briefly through the sign-in host before returning to the item.
const signedOutPolls = 8

/** Run a task in a temporary browser that closes on success, failure and cancellation. */
export async function withBrowser<T>(
  launch: Launch,
  headless: boolean,
  signal: AbortSignal,
  task: (browser: Browser) => Promise<T>,
): Promise<T> {
  signal.throwIfAborted()
  const browser = await launch({ channel: 'chromium', chromiumSandbox: true, headless })
  const close = () => browser.close().catch(() => undefined)
  const stop = () => void close()
  signal.addEventListener('abort', stop, { once: true })
  try {
    signal.throwIfAborted()
    return await task(browser)
  } finally {
    signal.removeEventListener('abort', stop)
    await close()
  }
}

/** Whether the page shows the item, by its address and by a link that only the item renders. */
async function showsItem(page: Page, target: MediaTarget, url: string) {
  if (page.url() !== url) return false
  return (await page.locator(`a[href*="${itemPath(target)}"]`).count()) > 0
}

/** Wait for the user to sign in and open the item, without touching the page. */
export async function waitForLogin(
  context: BrowserContext,
  target: MediaTarget,
  limits: Limits,
  signal: AbortSignal,
): Promise<MediaSession> {
  const url = itemUrl(target, 'details')
  for (;;) {
    const pages = context.pages()
    if (!pages.length) throw new Error('The window was closed.')
    for (const page of pages) {
      // A navigation in progress may discard the page being inspected; the next poll retries.
      if (!(await showsItem(page, target, url).catch(() => false))) continue
      const userAgent = await page.evaluate(() => navigator.userAgent)
      const cookies = await context.cookies()
      const own = cookies.filter((cookie) => zohoHost(cookie.domain.replace(/^\./, '')))
      return { cookies: own, userAgent }
    }
    await sleep(limits.pollMs, undefined, { signal })
  }
}

/** Open a silent context with the saved session. Images from other sites are not requested. */
export async function openSession(
  browser: Browser,
  session: MediaSession,
): Promise<BrowserContext> {
  const context = await browser.newContext({
    acceptDownloads: false,
    locale: 'pt-BR',
    storageState: { cookies: session.cookies, origins: [] },
    userAgent: session.userAgent,
  })
  await context.route(
    (url) => !zohoHost(url.hostname),
    (route) => (route.request().resourceType() === 'image' ? route.abort() : route.fallback()),
  )
  return context
}

/** Open one tab of the item and confirm it, or report that the session has ended. */
export async function openItem(
  page: Page,
  tab: 'attachments' | 'description' | 'details',
  { target, limits, signal }: Visit,
): Promise<void> {
  const url = itemUrl(target, tab)
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: limits.pageMs })
  const deadline = Date.now() + limits.pageMs
  let away = 0
  for (;;) {
    if (await showsItem(page, target, url).catch(() => false)) return
    away = new URL(page.url()).hostname === 'sprints.zoho.com' ? 0 : away + 1
    const expired = Date.now() >= deadline
    if (away >= signedOutPolls || (away && expired)) throw new LoginRequired()
    if (expired) throw new Error('The item did not open.')
    await sleep(limits.pollMs, undefined, { signal })
  }
}
