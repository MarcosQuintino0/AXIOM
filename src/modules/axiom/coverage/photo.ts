/**
 * Real pictures of the screens, taken from the local address registered for the product. The
 * browser only reads: any other origin and any request that could change data is blocked.
 */
import type { Browser, Page } from 'playwright'

import { redact } from '../../../context/safety.js'
import { authorizedOrigin } from '../probes.js'
import { comparablePath } from './areas.js'
import type { PhotoBox } from './model.js'

const viewport = { width: 1280, height: 800 }
const patience = { page: 12_000, quiet: 4000 }
const maxBoxes = 60

/** The picture could not be taken. The message is fixed text, safe to show. */
export class PhotoFailure extends Error {}

export interface Shot {
  body: Buffer
  width: number
  height: number
  boxes: PhotoBox[]
}

/** Whether an address is the same screen, with a value in each variable part. */
export function fitsScreen(pattern: string, path: string) {
  if (!/^\/[\w\-./~%]*$/.test(path) || path.includes('..') || path.startsWith('//')) return false
  const wanted = comparablePath(pattern).split('/')
  const given = path.replace(/(?<=.)\/+$/, '').split('/')
  return (
    wanted.length === given.length &&
    wanted.every((part, index) => (part.includes('{}') ? !!given[index] : part === given[index]))
  )
}

/** Whether the address still has a part that only the person knows. */
export const isOpenPath = (path: string) => comparablePath(path).includes('{}')

/** Fields and buttons with their visible names. It runs inside the page and changes nothing. */
function readBoxes(limit: number) {
  const controls = document.querySelectorAll<HTMLElement>('input,select,textarea,button')
  return [...controls].slice(0, limit * 3).flatMap((control) => {
    const rect = control.getBoundingClientRect()
    const labels = 'labels' in control ? (control as HTMLInputElement).labels : null
    const name =
      labels?.[0]?.innerText ||
      control.getAttribute('aria-label') ||
      (control.tagName === 'BUTTON' ? control.innerText : '') ||
      control.getAttribute('placeholder') ||
      ''
    if (rect.width < 2 || rect.height < 2 || !name.trim()) return []
    const { x, y, width, height } = rect
    return [{ label: name.trim().slice(0, 80), x, y: y + scrollY, width, height }]
  })
}

async function openScreen(page: Page, url: URL) {
  const response = await page
    .goto(url.href, { waitUntil: 'load', timeout: patience.page })
    .catch(() => undefined)
  if (!response) throw new PhotoFailure('O produto não respondeu no endereço local cadastrado.')
  if (response.status() >= 400)
    throw new PhotoFailure(`A tela respondeu com o código ${response.status()}.`)
  // Screens that keep a connection open never become quiet, so this wait has an end.
  await page.waitForLoadState('networkidle', { timeout: patience.quiet }).catch(() => undefined)
  const shown = new URL(page.url())
  if (shown.pathname.replace(/\/+$/, '') !== url.pathname.replace(/\/+$/, ''))
    throw new PhotoFailure(
      'O produto abriu outra tela, como a de entrada. Nenhuma foto foi guardada.',
    )
}

async function shoot(page: Page): Promise<Shot> {
  const body = await page.screenshot({ animations: 'disabled', caret: 'hide' })
  const found = await page.evaluate(readBoxes, maxBoxes)
  const boxes = found
    .filter(({ y, height }) => y + height <= viewport.height)
    .slice(0, maxBoxes)
    .map(({ label, x, y, width, height }): PhotoBox => ({
      label: redact(label),
      box: [
        x / viewport.width,
        y / viewport.height,
        width / viewport.width,
        height / viewport.height,
      ],
    }))
  return { body, boxes, ...viewport }
}

/** Take the picture of one screen in a clean session, with no login and no saved data. */
export async function photograph(browser: Browser, base: string, path: string): Promise<Shot> {
  const origin = authorizedOrigin(base)
  const url = new URL(path, origin)
  if (url.origin !== origin) throw new PhotoFailure('O endereço está fora do produto cadastrado.')
  const context = await browser.newContext({
    ...{ viewport, locale: 'pt-BR', serviceWorkers: 'block', acceptDownloads: false },
  })
  try {
    await context.route('**/*', (route) => {
      const request = route.request()
      const own = new URL(request.url()).origin === origin
      const allowed = own && ['GET', 'HEAD'].includes(request.method())
      return allowed ? route.continue() : route.abort()
    })
    await context.routeWebSocket('**/*', (socket) => socket.close())
    const page = await context.newPage()
    await openScreen(page, url)
    return await shoot(page)
  } catch (error) {
    throw error instanceof PhotoFailure
      ? error
      : new PhotoFailure('Não foi possível fotografar a tela.')
  } finally {
    await context.close()
  }
}
