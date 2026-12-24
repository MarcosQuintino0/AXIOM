import type { Page } from 'playwright'

/** One element that moved and, when known, what was put on the page above it. */
export interface ShiftCause {
  /** Selector of the element that moved. */
  moved: string
  /** Selector of the element inserted above it right before the move; empty when none was seen. */
  inserted: string
  score: number
  /** When it moved, in milliseconds since the navigation started. */
  at?: number
}

/**
 * Page script that records, for each layout shift, an element that had just been inserted above
 * the one that moved. Lighthouse names images and fonts, but not content that arrives late.
 */
export const shiftScript = `(() => {
  if (window !== window.top || !('PerformanceObserver' in window)) return
  const added = []
  window.__qaShifts = []
  const name = (element) => {
    const parts = []
    for (let node = element; node && node.tagName !== 'BODY' && parts.length < 3; node = node.parentElement) {
      const id = node.id ? '#' + node.id : ''
      const style = node.classList.length ? '.' + [...node.classList].slice(0, 2).join('.') : ''
      parts.unshift(node.tagName.toLowerCase() + id + style)
      if (id) break
    }
    return parts.join(' > ')
  }
  new MutationObserver((records) => {
    for (const record of records)
      for (const node of record.addedNodes)
        if (node.nodeType === 1) added.push({ node, at: performance.now() })
    if (added.length > 500) added.splice(0, added.length - 500)
  }).observe(document, { childList: true, subtree: true })
  const above = (item, rect) => {
    const box = item.node.getBoundingClientRect()
    return box.height > 0 && box.bottom <= rect.top + 2 && box.left < rect.right && box.right > rect.left
  }
  // Only an element about as tall as the distance moved explains the move.
  const distance = (item, moved) => Math.abs(item.node.getBoundingClientRect().height - moved)
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries())
        for (const source of entry.sources || []) {
          const moved = source.node
          if (!moved || moved.nodeType !== 1) continue
          const down = source.currentRect.top - source.previousRect.top
          if (down <= 0) continue
          const recent = added.filter((item) => item.node.isConnected && item.node !== moved
            && !item.node.contains(moved) && entry.startTime - item.at >= 0
            && entry.startTime - item.at < 500 && above(item, source.currentRect)
            && distance(item, down) <= down * 0.4)
          const last = recent.sort((a, b) => distance(a, down) - distance(b, down))[0]
          window.__qaShifts.push({ moved: name(moved), inserted: last ? name(last.node) : '', score: entry.value, at: Math.round(entry.startTime) })
        }
    }).observe({ type: 'layout-shift', buffered: true })
  } catch {}
})();`

/** What the page recorded during the last visit; empty when it recorded nothing. */
export async function readShifts(page: Page): Promise<ShiftCause[]> {
  return (
    page
      // type rationale: __qaShifts is filled by the init script of this file, outside the DOM types.
      .evaluate(() => (window as unknown as { __qaShifts?: ShiftCause[] }).__qaShifts ?? [])
      .catch(() => [])
  )
}
