import { isRecord } from '../../../contracts/record.js'

function pointer(document: unknown, reference: string): unknown {
  const parts = reference.split('/')
  if (parts[0] !== '#' || parts.length < 2 || parts.length > 20) return
  let value: unknown = document
  for (const part of parts.slice(1)) {
    if (!isRecord(value) || /%(?:[\da-f]{2})|~(?![01])/iu.test(part)) return
    const key = part.replaceAll('~1', '/').replaceAll('~0', '~')
    if (!Object.hasOwn(value, key)) return
    value = value[key]
  }
  return value
}

/** Chase only unambiguous, bounded references inside the current OpenAPI JSON document. */
export function documentReader(document: unknown) {
  return (source: unknown): unknown => {
    let value = source
    const seen = new Set<string>()
    while (isRecord(value) && Object.hasOwn(value, '$ref')) {
      const ref = value.$ref
      if (typeof ref !== 'string' || Object.keys(value).length !== 1) return
      if (seen.has(ref) || seen.size >= 10 || ref.length > 1024) return
      seen.add(ref)
      value = pointer(document, ref)
    }
    return value
  }
}
