import { readFileSync } from 'node:fs'

function stringEnd(text: string, start: number) {
  let index = start + 1
  while (text[index] !== '"') index += text[index] === '\\' ? 2 : 1
  return index
}

function addField(fields: Set<string>, literal: string) {
  const name: unknown = JSON.parse(literal)
  if (typeof name !== 'string') throw new SyntaxError('Invalid automation JSON field')
  if (fields.has(name)) throw new SyntaxError('Repeated automation JSON field')
  fields.add(name)
}

function requireUniqueFields(text: string) {
  const objects: Set<string>[] = []
  const colon = /\s*:/y
  // After syntax validation, only an object member name can precede a colon.
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (char === '{') objects.push(new Set())
    else if (char === '}') objects.pop()
    else if (char === '"') {
      const end = stringEnd(text, index)
      const fields = objects.at(-1)
      colon.lastIndex = end + 1
      if (fields && colon.test(text)) addField(fields, text.slice(index, end + 1))
      index = end
    }
  }
}

/** Parse automation input without allowing a later object member to replace an earlier one. */
export function strictJson(
  text: string,
  reviver?: (key: string, value: unknown, context?: { source?: string }) => unknown,
): unknown {
  let value: unknown
  try {
    value = JSON.parse(text, reviver)
  } catch (error) {
    // Native syntax errors can include part of the input. Keep validation errors intact.
    if (error instanceof SyntaxError) error.message = 'Invalid automation JSON'
    throw error
  }
  requireUniqueFields(text)
  return value
}

/** Read a local automation input, preserving support for a UTF-8 byte order mark. */
export function readAutomationJson(file: string): unknown {
  return strictJson(readFileSync(file, 'utf8').replace(/^\uFEFF/u, ''))
}
