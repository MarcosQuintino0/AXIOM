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

/** Identifies contrast, pointer, clipping and keyboard signals from measured values. */
export function classifyFormSignals(
  position: number,
  facts: FormElementFacts,
  measurements: FormMeasurements,
): FormSignal[] {
  if (!measurements.visible || facts.hidden || measurements.disabled) return []
  const { contrast, centerReceivesPointer, clippedX, clippedY, tabIndex } = measurements
  const element = { position, type: facts.type }
  const signals: FormSignal[] = []
  if (facts.text && !facts.custom && contrast !== null && contrast < (facts.large ? 3 : 4.5)) {
    signals.push({ ...element, reason: 'contrast', measured: contrast })
  }
  if (facts.interactive && !facts.custom && centerReceivesPointer === false) {
    signals.push({ ...element, reason: 'pointer', measured: false })
  }
  if (facts.text && (clippedX || clippedY)) {
    signals.push({ ...element, reason: 'clipping', measured: clippedX ? 'horizontal' : 'vertical' })
  }
  if (facts.interactive && tabIndex !== undefined && tabIndex < 0) {
    signals.push({ ...element, reason: 'keyboard', measured: tabIndex })
  }
  return signals
}
