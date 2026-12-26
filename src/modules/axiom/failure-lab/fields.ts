import type { Locator, Page } from 'playwright'

import type { ScreenField } from './model.js'

/** Recorded instead of the content of a control that the laboratory must not read. */
const unreadText = 'valor não lido pelo laboratório'

/**
 * Text that a person sees in the field, or undefined when it must not be read. The text of a
 * control is its value. Only plain types are read, so a password or a hidden value never leaves
 * the page.
 */
export async function readText(field: Locator): Promise<string | undefined> {
  const text = await field.evaluate((element) => {
    if (element instanceof HTMLTextAreaElement) return element.value
    if (element instanceof HTMLSelectElement) return null
    if (!(element instanceof HTMLInputElement))
      return element instanceof HTMLElement ? element.innerText : ''
    const plain = ['text', 'search', 'number', 'date'].includes(element.type)
    const secret = /password|one-time-code|cc-/.test(element.autocomplete)
    return plain && !secret ? element.value : null
  })
  return text?.trim()
}

/** Fields that the page declares for the tests, as they are now. */
export async function readFields(page: Page): Promise<ScreenField[]> {
  const found = await page.locator('[data-testid]').all()
  return Promise.all(
    found.map(async (field) => ({
      id: (await field.getAttribute('data-testid')) ?? '',
      label: (await field.getAttribute('data-label')) ?? '',
      text: (await readText(field)) ?? unreadText,
    })),
  )
}
