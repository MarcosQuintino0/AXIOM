/** DOM facts used by the form audit without retaining text or input values. */
export interface FormElementFacts {
  type: string
  interactive: boolean
  text: boolean
  large: boolean
  custom: boolean
  hidden: boolean
}

/** Measurements consumed by the form-audit rules. */
export interface FormMeasurements {
  visible: boolean
  disabled: boolean
  contrast: number | null
  centerReceivesPointer: boolean | null
  clippedX: boolean
  clippedY: boolean
  tabIndex: number | undefined
}

type SignalFinding =
  | { reason: 'contrast'; measured: number }
  | { reason: 'pointer'; measured: false }
  | { reason: 'clipping'; measured: 'horizontal' | 'vertical' }
  | { reason: 'keyboard'; measured: number }

/** One observable signal tied to its position in the audit. */
export type FormSignal = { position: number; type: string } & SignalFinding

function contrastFinding(
  facts: FormElementFacts,
  { contrast }: FormMeasurements,
): SignalFinding | undefined {
  if (!facts.text || facts.custom || contrast === null) return
  const minimum = facts.large ? 3 : 4.5
  if (contrast < minimum) return { reason: 'contrast', measured: contrast }
  return undefined
}

function pointerFinding(
  facts: FormElementFacts,
  { centerReceivesPointer }: FormMeasurements,
): SignalFinding | undefined {
  if (facts.interactive && !facts.custom && centerReceivesPointer === false)
    return { reason: 'pointer', measured: false }
  return undefined
}

function clippingFinding(
  facts: FormElementFacts,
  { clippedX, clippedY }: FormMeasurements,
): SignalFinding | undefined {
  if (facts.text && (clippedX || clippedY))
    return { reason: 'clipping', measured: clippedX ? 'horizontal' : 'vertical' }
  return undefined
}

function keyboardFinding(
  facts: FormElementFacts,
  { tabIndex }: FormMeasurements,
): SignalFinding | undefined {
  if (facts.interactive && tabIndex !== undefined && tabIndex < 0)
    return { reason: 'keyboard', measured: tabIndex }
  return undefined
}

const auditOrder = [contrastFinding, pointerFinding, clippingFinding, keyboardFinding]

/** Report observable signals in stable audit order, excluding inactive controls. */
export function classifyFormSignals(
  position: number,
  facts: FormElementFacts,
  measurements: FormMeasurements,
): FormSignal[] {
  if (!measurements.visible || facts.hidden || measurements.disabled) return []
  const signals: FormSignal[] = []
  for (const evaluate of auditOrder) {
    const finding = evaluate(facts, measurements)
    if (finding) signals.push({ position, type: facts.type, ...finding })
  }
  return signals
}
