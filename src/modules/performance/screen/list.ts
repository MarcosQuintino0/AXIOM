import type { Page } from 'playwright'

import { findTimeMark, type Mark, rowOf } from './mark.js'

const LIST = '.network-log-grid .data-container'

/**
 * The list only draws the rows in sight, so it is scrolled from the top until the row of the
 * request exists, and then until that row is the first one under the header.
 */
async function scrollToRow(panel: Page, requestId: string): Promise<void> {
  await panel.locator(LIST).evaluateAll(async (lists, selector) => {
    const list = lists[0]
    if (!list) return
    const step = Math.max(1, list.clientHeight / 2)
    for (let top = 0; ; top += step) {
      list.scrollTop = top
      // Two frames: one for the scroll, one for the rows it brings.
      await new Promise(requestAnimationFrame)
      await new Promise(requestAnimationFrame)
      const row = list.querySelector(selector)
      if (row) {
        const header = list.querySelector('thead') ?? list
        const edge = header === list ? 'top' : 'bottom'
        list.scrollTop += row.getBoundingClientRect().top - header.getBoundingClientRect()[edge]
        return
      }
      if (top >= list.scrollHeight - list.clientHeight) return
    }
  }, rowOf(requestId))
}

/**
 * Picture of the list with the time of this call in it. The place must be the same right before and
 * after the picture; a picture that does not show the measured call is never returned.
 */
export async function pictureCall(
  panel: Page,
  call: { requestId: string; tempo_ms: number },
  timeout: number,
): Promise<{ rede: Buffer; marca: Mark }> {
  const limit = Date.now() + timeout
  do {
    if (!(await findTimeMark(panel, call))) await scrollToRow(panel, call.requestId)
    const before = await findTimeMark(panel, call)
    if (before) {
      const rede = await panel.screenshot()
      const after = await findTimeMark(panel, call)
      if (JSON.stringify(before) === JSON.stringify(after)) return { rede, marca: before }
    }
    await panel.evaluate(() => new Promise(requestAnimationFrame))
  } while (Date.now() < limit)
  throw new Error(
    `A chamada medida (${call.tempo_ms} ms) não apareceu na imagem da aba Network, e nada é gravado. A lista do DevTools provavelmente não parou de mudar: desligue a atualização automática da tela, se houver, e capture de novo.`,
  )
}
