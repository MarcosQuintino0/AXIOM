import type { Locator } from 'playwright'

import { classifyFormSignals, type FormSignal } from './form-signals.js'
import { inspect } from './inspect.js'

interface FormObservation {
  position: number
  type: string
  visible: boolean
  contrast: number | null
  disabled: boolean
}

/** Measures form and content elements without retaining text or input values. */
export async function formAudit(scope: Locator, timeout = 4000) {
  const selector =
    'button,input:not([type=hidden]),select,textarea,label,output,h1,h2,h3,a[href],[role=button],[role=heading]'
  const nodes = scope.locator(selector)
  const total = await nodes.count()
  const start = Date.now()
  const signals: FormSignal[] = []
  const observations: FormObservation[] = []
  for (let index = 0; index < Math.min(total, 60); index++) {
    if (Date.now() - start > timeout * 0.85) break
    const node = nodes.nth(index)
    const facts = await node.evaluate((element) => {
      const style = getComputedStyle(element)
      const fontSize = parseFloat(style.fontSize)
      return {
        type: element.localName,
        interactive: element.matches('button,input,select,textarea,a[href],[role=button]'),
        text: element.matches('input,textarea,select') || Boolean(element.textContent?.trim()),
        large: fontSize >= 24 || (fontSize >= 18.67 && Number(style.fontWeight) >= 700),
        custom: element.matches(
          'input[type=checkbox],input[type=radio],input[type=color],input[type=range]',
        ),
        hidden: Boolean(element.closest('[hidden],[aria-hidden=true],[inert]')),
      }
    })
    const measurements = await inspect(node, timeout)
    const { visible, contrast, disabled } = measurements
    const position = index + 1
    observations.push({ position, type: facts.type, visible, contrast, disabled })
    signals.push(...classifyFormSignals(position, facts, measurements))
  }
  return {
    total,
    examined: observations.length,
    truncated: total > observations.length,
    signals,
    observations,
  }
}
