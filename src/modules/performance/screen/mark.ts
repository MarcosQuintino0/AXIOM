import type { Page } from 'playwright'

import type { Tela } from '../../../contracts/performance.js'
import { sameTime } from './time.js'

/** Place of the time of a call in the Network picture, in pixels of the image. */
export type Mark = NonNullable<Tela['marca']>

/** Row of one request in the list; the ID comes from the browser, so it names exactly one. */
export const rowOf = (requestId: string): string => `tr[data-network-request-id="${requestId}"]`

interface Row {
  text: string
  /** Rectangle of the written time in CSS pixels; null when the cell is empty. */
  rect: { left: number; top: number; right: number; bottom: number } | null
  /** False when something else is drawn over either end of the text. */
  uncovered: boolean
  window: { largura: number; altura: number; scale: number }
}

/** The row of the request, when the list has drawn it, with where its time is. */
function readRows(panel: Page, requestId: string): Promise<Row[]> {
  return panel.locator(rowOf(requestId)).evaluateAll((rows) =>
    rows.map((row) => {
      const cell = row.querySelector('td.time-column')!
      const view = { largura: innerWidth, altura: innerHeight, scale: devicePixelRatio }
      const node = cell.firstChild
      if (!node) return { text: '', rect: null, uncovered: false, window: view }
      const range = document.createRange()
      range.selectNodeContents(node)
      const { left, top, right, bottom } = range.getBoundingClientRect()
      // The list lives in a shadow root, so the hit test must be asked there.
      const host = cell.getRootNode()
      const root = host instanceof ShadowRoot ? host : document
      const middle = (top + bottom) / 2
      const uncovered =
        cell.contains(root.elementFromPoint(left + 1, middle)) &&
        cell.contains(root.elementFromPoint(right - 1, middle))
      const rect = { left, top, right, bottom }
      return { text: node.textContent ?? '', rect, uncovered, window: view }
    }),
  )
}

/** In image pixels, or null when the text is cut off or covered, so it is not in the picture. */
function pictured({ rect, uncovered, window }: Row): Mark | null {
  if (!rect || !uncovered) return null
  const { left, top, right, bottom } = rect
  const inside = left >= 0 && top >= 0 && right <= window.largura && bottom <= window.altura
  if (!inside || right <= left || bottom <= top) return null
  const { scale } = window
  return {
    x: Math.floor(left * scale),
    y: Math.floor(top * scale),
    largura: Math.floor((right - left) * scale),
    altura: Math.floor((bottom - top) * scale),
  }
}

/** Where the time of this call is written; null when it is not in the picture. */
export async function findTimeMark(
  panel: Page,
  call: { requestId: string; tempo_ms: number },
): Promise<Mark | null> {
  const [row] = await readRows(panel, call.requestId)
  return row && sameTime(row.text, call.tempo_ms) ? pictured(row) : null
}
