import type { Page, Request } from 'playwright'

import type { PageWatch } from './watch.js'

/** Quiet period that means the screen stopped changing. */
const QUIET_MS = 700
/** A screen that never stops is read after this long. */
const CAP_MS = 10_000

/**
 * Script of the page: notes the last DOM change and the short timers still waiting, so content
 * that arrives late on purpose (a notice after some seconds) is waited for.
 */
export const QUIET_SCRIPT = `(() => {
  const state = { last: performance.now(), timers: new Set() }
  window.__qaQuiet = state
  new MutationObserver(() => { state.last = performance.now() })
    .observe(document, { childList: true, subtree: true, attributes: true, characterData: true })
  const set = window.setTimeout.bind(window)
  const clear = window.clearTimeout.bind(window)
  window.setTimeout = (handler, delay, ...args) => {
    if (typeof handler !== 'function' || delay > 5000) return set(handler, delay, ...args)
    const id = set(() => { state.timers.delete(id); state.last = performance.now(); handler(...args) }, delay)
    state.timers.add(id)
    return id
  }
  window.clearTimeout = (id) => { state.timers.delete(id); clear(id) }
})()`

const domQuiet = (quiet: number): boolean => {
  // type rationale: __qaQuiet is set in the page by the init script above, outside the DOM types.
  const state = (window as unknown as { __qaQuiet?: { last: number; timers: Set<number> } })
    .__qaQuiet
  return !state || (performance.now() - state.last >= quiet && state.timers.size === 0)
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Wait until the network and the DOM are quiet, or give up after the cap. The quiet period is
 * counted from this call, made after an action: a delayed request (a search that waits before
 * asking) has time to be born, however long the screen had been still before. The requests in
 * `held` are being kept waiting on purpose and do not count.
 */
export async function settle(
  page: Page,
  watch: PageWatch,
  held?: ReadonlySet<Request>,
): Promise<void> {
  const start = Date.now()
  while (Date.now() - start < CAP_MS) {
    await pause(100)
    if (Date.now() - start < QUIET_MS || watch.pending(held) || watch.idleFor() < QUIET_MS) continue
    // A navigation in progress destroys the context: the next turn asks again.
    if (await page.evaluate(domQuiet, QUIET_MS).catch(() => false)) return
  }
}
