import type { Page, Request } from 'playwright'

import { maskText } from '../privacy.js'

/** Requests whose answer carries data; assets are not compared. */
const DATA = new Set(['document', 'xhr', 'fetch'])

/** Everything the page asked and complained about since the watch started. */
export interface PageWatch {
  console: Set<string>
  failures: Set<string>
  calls: string[]
  downloads: Promise<string>[]
  maxSimultaneous: () => number
  /** Requests of any kind still waiting for an answer. */
  pending: () => number
  /** Milliseconds since a request last started or ended. */
  idleFor: () => number
}

/** Drop what changes between two builds of the same page: host and content hash of files. */
export function normalizeMessage(text: string, secrets: readonly string[]): string {
  const clean = text
    .replace(/https?:\/\/[^/\s)'"]+/g, '')
    .replace(/-[\w-]{8}\.(js|css)(:\d+)*/g, '-*.$1')
    .split('\n')[0]!
  return maskText(clean, secrets).slice(0, 200)
}

/** "GET /path?a=1&b=2", with the query sorted so that its order does not matter. */
export function callKey(method: string, address: string, secrets: readonly string[]): string {
  const url = new URL(address)
  url.searchParams.sort()
  const query = url.searchParams.toString()
  return maskText(`${method} ${url.pathname}${query ? '?' + query : ''}`, secrets)
}

async function downloadSummary(
  download: import('playwright').Download,
  secrets: readonly string[],
): Promise<string> {
  const { statSync } = await import('node:fs')
  const path = await download.path().catch(() => null)
  const size = path ? statSync(path).size : 0
  await download.delete().catch(() => undefined)
  const name = maskText(download.suggestedFilename(), secrets)
  return `${name} (${size > 0 ? 'com conteúdo' : 'vazio'})`
}

/** Start recording the page. `ignore` leaves out the helper page of the tool itself. */
export function watchPage(page: Page, secrets: readonly string[], ignore: string): PageWatch {
  const inFlight = new Set<Request>()
  const data = new Set<Request>()
  let max = 0
  let changed = Date.now()
  const finish = (request: Request) => {
    inFlight.delete(request)
    data.delete(request)
    changed = Date.now()
  }
  const watch: PageWatch = {
    console: new Set(),
    failures: new Set(),
    calls: [],
    downloads: [],
    maxSimultaneous: () => max,
    pending: () => inFlight.size,
    idleFor: () => Date.now() - changed,
  }
  page.on('console', (message) => {
    if (message.type() === 'error')
      watch.console.add('console: ' + normalizeMessage(message.text(), secrets))
  })
  page.on('pageerror', (error) =>
    watch.console.add('erro da página: ' + normalizeMessage(error.message, secrets)),
  )
  page.on('request', (request) => {
    if (request.url().includes(ignore)) return
    inFlight.add(request)
    changed = Date.now()
    if (!DATA.has(request.resourceType())) return
    data.add(request)
    max = Math.max(max, data.size)
    watch.calls.push(callKey(request.method(), request.url(), secrets))
  })
  page.on('requestfinished', finish)
  page.on('requestfailed', (request) => {
    const reason = request.failure()?.errorText ?? ''
    if (inFlight.has(request) && !reason.includes('ERR_ABORTED'))
      watch.failures.add(
        `falhou: ${normalizeMessage(callKey(request.method(), request.url(), secrets), secrets)}`,
      )
    finish(request)
  })
  page.on('download', (download) => watch.downloads.push(downloadSummary(download, secrets)))
  return watch
}
