import { posix } from 'node:path'

import { conditionKey } from '../../scenario.js'

function relativeReference(ref: string) {
  const separator = ref.indexOf('#')
  const file = (separator === -1 ? ref : ref.slice(0, separator)).replaceAll('\\', '/')
  if (file.startsWith('/') || !/^[\p{L}\p{M}\p{N}_.() /-]+$/u.test(file)) return undefined
  if (file.split('/').some((segment) => segment !== segment.trim())) return undefined

  return {
    path: posix.normalize(file),
    anchor: separator === -1 ? '' : ref.slice(separator),
    explicit: /(?:^|\/)\.\.?\//u.test(file) || /\.[A-Za-z][A-Za-z0-9_-]*$/u.test(file),
  }
}

function reviewLabel(ref: string) {
  // Preserve the literal path, query and fragment. URL parsing would collapse dot segments.
  const origin = /^https?:\/\/[^/?#]+/iu.exec(ref)?.[0]
  if (origin) return origin.toLowerCase() + ref.slice(origin.length)
  if (/^(?:[A-Za-z]:)?[/\\]/u.test(ref)) return ref
  const hash = ref.indexOf('#')
  if (hash < 0) return conditionKey(ref)
  return conditionKey(ref.slice(0, hash)) + ref.slice(hash)
}

/** Compare relative paths lexically. A dot segment or a file extension supplies path syntax. */
export function sameReference(
  first: string,
  second: string,
  labels: 'literal' | 'normalized' = 'literal',
) {
  if (first === second) return true
  const left = relativeReference(first)
  const right = relativeReference(second)
  if (left && right && (left.explicit || right.explicit))
    return left.path === right.path && left.anchor === right.anchor
  return labels === 'normalized' && reviewLabel(first) === reviewLabel(second)
}
