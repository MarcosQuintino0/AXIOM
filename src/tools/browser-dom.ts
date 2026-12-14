import type { Locator, Page } from 'playwright'

import { requiredString } from './browser-operation.js'
import { localUrl } from './browser-origin.js'
import type { BrowserSnapshot } from './browser-types.js'
import { isRecord } from './browser-values.js'

const snapshotLimit = 12_000

/** Resolves a declarative target with an exact match unless explicitly disabled. */
export function locatorFor(page: Page, input: unknown): Locator {
  if (typeof input === 'string') return page.locator(`css=${requiredString(input, 'target')}`)
  if (!isRecord(input)) throw new Error('A CSS, role, label, text, or testId target is required')
  const target = input
  if (target.css !== undefined)
    return page.locator(`css=${requiredString(target.css, 'target.css')}`)
  if (target.testId !== undefined)
    return page.getByTestId(requiredString(target.testId, 'target.testId'))

  const exact = target.exact ?? true
  if (typeof exact !== 'boolean') throw new Error('target.exact must be a boolean')
  if (target.role !== undefined) {
    const name = target.name === undefined ? undefined : requiredString(target.name, 'target.name')
    // Playwright validates ARIA roles when it resolves the selector.
    const role = requiredString(target.role, 'target.role') as Parameters<Page['getByRole']>[0]
    return page.getByRole(role, { ...(name === undefined ? {} : { name }), exact })
  }
  if (target.label !== undefined)
    return page.getByLabel(requiredString(target.label, 'target.label'), { exact })
  if (target.text !== undefined)
    return page.getByText(requiredString(target.text, 'target.text'), { exact })
  throw new Error('A CSS, role, label, text, or testId target is required')
}

/** Captures page identity and accessibility evidence after validating the live URL. */
export async function snapshot(page: Page, base: URL, timeout: number): Promise<BrowserSnapshot> {
  const url = localUrl(page.url(), base).href
  const aria = await page.locator('body').ariaSnapshot({ timeout })
  return {
    url,
    title: await page.title(),
    aria: aria.slice(0, snapshotLimit),
    truncated: aria.length > snapshotLimit,
  }
}

/** Reads one supported DOM property through Playwright. */
export async function locatorValue(locator: Locator, property: unknown, timeout: number) {
  switch (property) {
    case 'visible':
      return locator.isVisible()
    case 'count':
      return locator.count()
    case 'text':
      return (await locator.innerText({ timeout })).trim()
    case 'texts':
      return (await locator.allInnerTexts()).map((value) => value.trim())
    case 'value':
      return locator.inputValue({ timeout })
    case 'checked':
      return locator.isChecked({ timeout })
    default:
      throw new Error(`Unknown target property: ${property}`)
  }
}

function geometrySnapshot(node: Element) {
  const { x, y, width, height, left, right, top, bottom } = node.getBoundingClientRect()
  const { clientWidth, clientHeight, scrollWidth, scrollHeight } = node
  const viewport = {
    width: document.documentElement.clientWidth,
    height: document.documentElement.clientHeight,
  }
  const clippingOverflow = ['hidden', 'clip', 'auto', 'scroll']
  const bounds = {
    clips(overflow: string, start: number, end: number, edge: number, size: number) {
      return clippingOverflow.includes(overflow) && (start < edge || end > edge + size)
    },
  }
  const clipped = { x: false, y: false }
  for (
    let parent = node.parentElement;
    parent && parent !== document.documentElement;
    parent = parent.parentElement
  ) {
    const style = getComputedStyle(parent)
    if (style.display === 'contents' || style.display === 'inline') continue
    const rect = parent.getBoundingClientRect()
    clipped.x ||= bounds.clips(
      style.overflowX,
      left,
      right,
      rect.left + parent.clientLeft,
      parent.clientWidth,
    )
    clipped.y ||= bounds.clips(
      style.overflowY,
      top,
      bottom,
      rect.top + parent.clientTop,
      parent.clientHeight,
    )
  }
  return {
    viewport,
    rect: { x, y, width, height },
    client: { width: clientWidth, height: clientHeight },
    scroll: { width: scrollWidth, height: scrollHeight },
    overflow: {
      x: Math.max(0, scrollWidth - clientWidth),
      y: Math.max(0, scrollHeight - clientHeight),
    },
    outside: { x: left < 0 || right > viewport.width, y: top < 0 || bottom > viewport.height },
    clipped,
  }
}

/** Observes clipping, overflow, and the bounding rectangle of a target. */
export async function readGeometry(locator: Locator, timeout: number) {
  return locator.evaluate(geometrySnapshot, undefined, { timeout })
}

/** Lists visible form controls with bounded labels and actionable selectors. */
export async function readControls(locator: Locator, timeout: number) {
  return locator.evaluate(
    (root) => {
      type Control = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | HTMLButtonElement
      // Object methods stay self-contained when tsx serializes the browser callback.
      const describe = {
        selector(element: Element) {
          const path = []
          for (let node: Element | null = element; node; node = node.parentElement) {
            if (node.id && document.querySelectorAll('#' + CSS.escape(node.id)).length === 1) {
              path.unshift('#' + CSS.escape(node.id))
              break
            }
            const index = node.parentElement
              ? [...node.parentElement.children].indexOf(node) + 1
              : 1
            path.unshift(node.localName + ':nth-child(' + index + ')')
          }
          return path.join('>')
        },
        label(element: Control) {
          const label = element.getAttribute('aria-label') || element.labels?.[0]?.innerText
          if (label) return label
          if (element.tagName === 'BUTTON') return element.innerText
          return 'placeholder' in element ? element.placeholder : ''
        },
      }
      const visible = [
        ...root.querySelectorAll<Control>('input:not([type=hidden]),textarea,select,button'),
      ].filter((el) => el.getClientRects().length && getComputedStyle(el).visibility === 'visible')
      const controls = visible.slice(0, 32).map((el) => ({
        type: el.type,
        disabled: el.disabled,
        label: describe.label(el).trim().slice(0, 100),
        css: describe.selector(el).slice(0, 500),
      }))
      return { count: visible.length, controls }
    },
    undefined,
    { timeout },
  )
}

/** Reads each direct cell of a visible row, preserving column boundaries. */
export async function readCells(row: Locator, timeout: number): Promise<string[]> {
  await row.waitFor({ state: 'visible', timeout })
  const values = await row
    .locator(':scope > td, :scope > th, :scope > [role="cell"], :scope > [role="gridcell"]')
    .allInnerTexts()
  if (!values.length) throw new Error('Expected one identifiable row with direct table cells')
  return values.map((value) => value.trim())
}
