import type { Page } from 'playwright'

import type { Tela } from '../../../contracts/performance.js'
import { sameTime } from './time.js'

/** Place of the time of a call in the Network picture, in pixels of the image. */
export type Mark = NonNullable<Tela['marca']>

interface Row {
  /** Full address, from the tooltip of the Name column. */
  url: string
  text: string
  /** Rectangle of the written time in CSS pixels; null when the cell is empty. */
  rect: { left: number; top: number; right: number; bottom: number } | null
  /** False when something else is drawn over either end of the text. */
  uncovered: boolean
  window: { largura: number; altura: number; scale: number }
}

/** Every row of the list, with where its time is drawn. */
function readRows(panel: Page): Promise<Row[]> {
  return panel.locator('tr:has(td.time-column)').evaluateAll((rows) =>
    rows.map((row) => {
      const url = row.querySelector('td.name-column')?.getAttribute('title') ?? ''
      const cell = row.querySelector('td.time-column')!
      const view = { largura: innerWidth, altura: innerHeight, scale: devicePixelRatio }
      const node = cell.firstChild
      if (!node) return { url, text: '', rect: null, uncovered: false, window: view }
      const range = document.createRange()
      range.selectNodeContents(node)
      const { left, top, right, bottom } = range.getBoundingClientRect()
      // The list lives in a shadow root, so the hit test must be asked there.
      const root = cell.getRootNode() as ShadowRoot
      const middle = (top + bottom) / 2
      const uncovered =
        cell.contains(root.elementFromPoint(left + 1, middle)) &&
        cell.contains(root.elementFromPoint(right - 1, middle))
      const rect = { left, top, right, bottom }
      return { url, text: node.textContent ?? '', rect, uncovered, window: view }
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

/**
 * Where the time of this call is written. Null unless exactly one row has its address and time:
 * a wrong circle would be worse than none.
 */
export async function findTimeMark(
  panel: Page,
  call: { url: string; tempo_ms: number },
): Promise<Mark | null> {
  const rows = await readRows(panel)
  const found = rows.filter((row) => row.url === call.url && sameTime(row.text, call.tempo_ms))
  return found.length === 1 ? pictured(found[0]!) : null
}
