import type { RelativePathOptions } from '../safety.js'
import { safeLabel, safeRelative } from '../safety.js'
import { words } from '../sources.js'

const termsLimit = 80
/** Deduplicate values in first-seen order. */
export const distinct = <T>(values: Iterable<T>) => [...new Set(values)]
/** Restrict declared sources to project files outside the QA session. */
export const projectPath = (source: unknown, options?: RelativePathOptions) => {
  const value = safeRelative(source, options)
  return value && !value.split('/').some((part) => part.toLowerCase() === '.qa') ? value : null
}
/** Normalize a label for the evidence index and limit its size. */
export const text = (value: unknown, limit: number) => safeLabel(value, limit).trim()
/** Keep a bounded set of unique search terms. */
export const tokens = (value: string) => distinct(words(value)).slice(0, termsLimit)
/** Index code terms after dropping quoted literals. */
export const codeTokens = (value: string) =>
  tokens(value.replace(/(["'\x60])(?:\\.|(?!\1).)*\1/g, ' '))
