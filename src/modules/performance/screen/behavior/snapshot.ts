import type { Page } from 'playwright'

import { maskText, safeScreenshot } from '../privacy.js'
import { normalizeMessage } from './watch.js'

/** Taller pages are cut in the picture; their text is still compared in full. */
const MAX_PICTURE_HEIGHT = 4000

/** What is on screen right now. */
export interface Snapshot {
  estrutura: string[]
  texto: string[]
  foco: string
  print: Buffer
}

interface PageState {
  controls: string[]
  focus: string
}

/**
 * Form controls, broken images and the focused element. Plain text: it runs inside the page,
 * where the helpers some loaders add to named functions do not exist.
 */
const PAGE_STATE = `(() => {
  const name = (element) => (element.labels?.[0]?.innerText ?? element.getAttribute('aria-label')
    ?? (element.innerText || element.getAttribute('name') || '')).trim().split('\\n')[0].slice(0, 60)
  const controls = [...document.querySelectorAll('input,select,textarea,button')]
    .filter((element) => element.checkVisibility())
    .map((element) => {
      const kind = element.type || element.tagName.toLowerCase()
      const value = kind === 'password' || element.tagName === 'BUTTON' ? '' : element.value
      const flags = (element.disabled ? ' desabilitado' : '') + (element.checked ? ' marcado' : '')
      return 'campo ' + kind + ' "' + name(element) + '" valor "' + value + '"' + flags
    })
  const images = [...document.images].filter((image) => image.checkVisibility())
    .map((image) => 'imagem "' + image.alt + '"' + (image.complete && !image.naturalWidth ? ' quebrada' : ''))
  const active = document.activeElement
  const focus = !active || active === document.body
    ? 'nenhum elemento' : active.tagName.toLowerCase() + ' "' + name(active) + '"'
  return { controls: [...controls, ...images], focus }
})()`

/** Hide the elements of `esconder` from the text readings; returns how to undo it. */
async function hide(page: Page, selectors: readonly string[]): Promise<() => Promise<void>> {
  const handles = (
    await Promise.all(selectors.map((item) => page.locator(item).elementHandles()))
  ).flat()
  const paint = (value: string) =>
    Promise.all(
      handles.map((handle) =>
        // type rationale: `esconder` selects page elements, which all have a style; Playwright types them as Node.
        handle.evaluate((node, display) => ((node as HTMLElement).style.display = display), value),
      ),
    )
  await paint('none')
  return async () => {
    await paint('')
  }
}

/** Picture of the whole page: the window is stretched because the secret check takes one view. */
async function picture(
  page: Page,
  hidden: readonly string[],
  secrets: readonly string[],
  height: number,
): Promise<Buffer> {
  const size = page.viewportSize()!
  const present: string[] = []
  for (const item of hidden) if (await page.locator(item).count()) present.push(item)
  const tall = Math.min(Math.max(height, size.height), MAX_PICTURE_HEIGHT)
  await page.setViewportSize({ width: size.width, height: tall })
  try {
    return await safeScreenshot(page, present, secrets)
  } finally {
    await page.setViewportSize(size)
  }
}

/** A list with thousands of rows takes long to read, but it must still be compared whole. */
const READ_LIMIT_MS = 60_000
const TOO_BIG =
  'Não deu para ler a tela inteira em 60 segundos: ela ficou presa ou tem conteúdo demais. Use um caso com menos linhas para conferir o comportamento'

async function accessibleTree(page: Page): Promise<string> {
  try {
    return await page.locator('body').ariaSnapshot({ timeout: READ_LIMIT_MS })
  } catch (cause) {
    throw new Error(TOO_BIG, { cause })
  }
}

/** Read the screen: texts for the comparison and a picture for a person. */
export async function takeSnapshot(
  page: Page,
  hidden: readonly string[],
  secrets: readonly string[],
): Promise<Snapshot> {
  const address = new URL(page.url())
  const show = await hide(page, hidden)
  // Read with `esconder` already hidden, so its controls are left out too.
  const state = await page.evaluate<PageState>(PAGE_STATE)
  const aria = await accessibleTree(page)
  const text = await page.locator('body').innerText()
  const title = await page.title()
  await show()
  // The picture keeps the hidden parts in place, so it needs the height with them.
  const height = await page.evaluate<number>('document.body.scrollHeight')
  const clean = (line: string) => maskText(line, secrets)
  return {
    estrutura: [
      `título: ${title}`,
      `endereço: ${normalizeMessage(address.href, secrets)}`,
      ...aria.split('\n'),
      ...state.controls,
    ].map(clean),
    texto: text
      .split('\n')
      .map((line) => clean(line.trim()))
      .filter(Boolean),
    foco: clean(state.focus),
    print: await picture(page, hidden, secrets, height),
  }
}
