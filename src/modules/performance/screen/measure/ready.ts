import { READY_MARK } from './metrics.js'
import { shiftScript } from './shifts.js'

/**
 * Script of the page that marks the moment the data is on screen: the selector exists and a frame
 * was painted after it. It watches attributes too, since screens often only flip one of them.
 */
export function readyScript(selector: string): string {
  return `${shiftScript}
(() => {
  if (window !== window.top) return
  const selector = ${JSON.stringify(selector)}
  let done = false
  const check = () => {
    if (done || !document.querySelector(selector)) return
    done = true
    observer.disconnect()
    requestAnimationFrame(() => requestAnimationFrame(() => performance.mark('${READY_MARK}')))
  }
  const observer = new MutationObserver(check)
  observer.observe(document, { childList: true, subtree: true, attributes: true })
  document.addEventListener('DOMContentLoaded', check)
})()`
}
