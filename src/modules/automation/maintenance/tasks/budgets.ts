/**
 * Fixed limits of one work sheet, in UTF-8 bytes unless the name says otherwise. Bytes are not
 * model tokens. Only optional content is cut to respect them.
 */
export const BUDGETS = {
  /** Compact JSON of the sheet without its `size` member. */
  sheetBytes: 32_000,
  /** Sum of the files that the sheet asks to open. */
  contextBytes: 120_000,
  /** One file of the context. */
  fileBytes: 60_000,
  /** Cases reached only transitively, on confirmed items. */
  transitiveCases: 30,
  /** Requirements without `protects` or `critical`, on confirmed items. */
  plainRequirements: 30,
  /** Files that are not mandatory for the item. */
  optionalFiles: 20,
  /** Names written for one omission. */
  namesBytes: 2_000,
} as const

export type Budgets = typeof BUDGETS

/** UTF-8 size of a text. */
export function utf8Bytes(value: string) {
  return Buffer.byteLength(value, 'utf8')
}

/** Content that was left out, never silently. */
export interface Omission {
  kind: 'cases' | 'requirements' | 'files'
  count: number
  /** As many names as fit; `count` is always exact. */
  names: string[]
  reason: 'list-budget' | 'context-budget' | 'file-budget' | 'sheet-budget'
}

/** Keep the leading names that fit in the budget for names. */
export function fitting(names: string[], limit: number = BUDGETS.namesBytes) {
  const kept: string[] = []
  let used = 0
  for (const name of names) {
    used += utf8Bytes(name)
    if (used > limit) break
    kept.push(name)
  }
  return kept
}

/** Describe what was left out, or nothing when everything fit. */
export function omission(
  kind: Omission['kind'],
  names: string[],
  reason: Omission['reason'],
): Omission[] {
  return names.length ? [{ kind, count: names.length, names: fitting(names), reason }] : []
}
