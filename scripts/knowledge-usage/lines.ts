import { requireThat } from '../../src/core/shared/assertions.js'

const maxLineChars = 64 * 1024

/** Yield nonblank lines without buffering more than one bounded line beyond the current chunk. */
export async function* readLines(input: AsyncIterable<string>): AsyncGenerator<string, void> {
  let pending = ''
  for await (const chunk of input) {
    const parts = (pending + chunk).split('\n')
    pending = parts.pop() ?? ''
    for (const part of parts) {
      requireThat(part.length <= maxLineChars, 'Input line too long')
      if (part.trim()) yield part.trim()
    }
    requireThat(pending.length <= maxLineChars, 'Input line too long')
  }
  if (pending.trim()) yield pending.trim()
}

/** Decode a line. Malformed text becomes undefined because JSON diagnostics may quote it. */
export function parseJson(line: string): unknown {
  try {
    const decoded: unknown = JSON.parse(line)
    return decoded
  } catch {
    return undefined
  }
}

/** Require exactly the named fields, so unexpected content is never silently accepted. */
export function hasExactly(row: Record<string, unknown>, fields: readonly string[]) {
  return (
    Object.keys(row).length === fields.length && fields.every((field) => Object.hasOwn(row, field))
  )
}
