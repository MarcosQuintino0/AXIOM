import { setTimeout as sleep } from 'node:timers/promises'

import type { BrowserContext, Page, Response } from 'playwright'

import { openItem } from './browser.js'
import type { Basket } from './image.js'
import { type Limits, LoginRequired, mediaId, type MediaTarget } from './model.js'

/** Shared inputs of both collection paths. */
export interface Collection {
  context: BrowserContext
  target: MediaTarget
  basket: Basket
  limits: Limits
  signal: AbortSignal
}

const declaredLength = (headers: Record<string, string>) => Number(headers['content-length'] ?? 0)

/** Repeat a check until it passes or the page has had time to settle. */
async function settle(
  { limits, signal }: Collection,
  done: () => boolean | Promise<boolean>,
): Promise<void> {
  const deadline = Date.now() + limits.settleMs
  while (!(await done()) && Date.now() < deadline) await sleep(limits.pollMs, undefined, { signal })
}

/** Use a page of its own, because changing only the fragment would not load the item again. */
async function withPage(context: BrowserContext, task: (page: Page) => Promise<void>) {
  const page = await context.newPage()
  try {
    await task(page)
  } finally {
    await page.close()
  }
}

const readLinks = (page: Page) =>
  page
    .locator('a[href]')
    .evaluateAll((nodes) => nodes.map((node) => String((node as HTMLAnchorElement).href)))

async function download(run: Collection, id: string, link: string) {
  const response = await run.context.request.get(link, {
    maxRedirects: 0,
    timeout: run.limits.pageMs,
    headers: { referer: 'https://sprints.zoho.com/' },
  })
  try {
    const redirect = response.headers().location ?? ''
    if (response.status() === 401 || redirect.startsWith('https://accounts.zoho.com/'))
      throw new LoginRequired()
    if (response.status() !== 200 || !run.basket.fits(declaredLength(response.headers()))) return
    run.basket.add('attachment', id, await response.body())
  } finally {
    await response.dispose()
  }
}

/** Download only the attachment links of the item that match an authorized reference. */
export async function collectAttachments(run: Collection): Promise<void> {
  const wanted = run.basket.missing('attachment')
  if (!wanted.size) return
  await withPage(run.context, async (page) => {
    await openItem(page, run.target, 'attachments', run.limits, run.signal)
    const links = new Map<string, string>()
    await settle(run, async () => {
      for (const link of await readLinks(page)) {
        const id = mediaId(link)
        if (id && wanted.has(id)) links.set(id, link)
      }
      return links.size === wanted.size
    })
    for (const [id, link] of links) await download(run, id, link)
  })
}

/** Keep the authorized images that the description itself loads, without new requests. */
export async function collectInline(run: Collection): Promise<void> {
  const wanted = run.basket.missing('inline')
  if (!wanted.size) return
  const seen = new Set<string>()
  const receive = async (response: Response) => {
    const id = mediaId(response.url())
    if (!id || !wanted.has(id) || response.status() !== 200) return
    if (run.basket.fits(declaredLength(response.headers())))
      run.basket.add('inline', id, await response.body())
    seen.add(id)
  }
  await withPage(run.context, async (page) => {
    // An unreadable body leaves the image missing; the page may still request it again.
    page.on('response', (response) => void receive(response).catch(() => undefined))
    await openItem(page, run.target, 'description', run.limits, run.signal)
    await settle(run, () => seen.size === wanted.size)
  })
}
