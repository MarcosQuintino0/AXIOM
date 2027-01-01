/** Where a rule was already written before the delivery. */
import { existsSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { approvedOnly } from '../knowledge-text.js'
import { contains, readText } from './copies.js'
import { document, flat } from './rules.js'

/** What the product says by itself: texts between quotes, and never a comment or a name. */
function spoken(code: string) {
  const plain = code.replaceAll(/\/\*[^]*?\*\//g, ' ').replaceAll(/^\s*(?:\/\/|#|\*).*$/gm, ' ')
  const quoted = /"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'|`([^`]*)`/g
  return [...plain.matchAll(quoted)].map((it) => it[1] ?? it[2] ?? it[3] ?? '').join(' ')
}

/**
 * Whether one sentence is in the documentation or in a text of the previous version, or in an
 * approved rule of the Acervo. A comment explains the code, which may be exactly what is wrong.
 */
export function wasWritten(room: string, source: string, sentence: string) {
  const said = flat(sentence)
  if (said.split(' ').length < 4) return false
  const name = source.replace(/^\/?(?:codigo|anterior|entregue)\//, '').replace(/:\d+$/, '')
  const [before, acervo] = [join(room, 'anterior'), join(room, 'acervo')]
  const read = (path: string) => {
    if (!existsSync(path) || !statSync(path).isFile()) return ''
    if (contains(acervo, path)) return approvedOnly(readText(path))
    if (!contains(before, path)) return ''
    return document.test(path) ? readText(path) : spoken(readText(path))
  }
  const copies = existsSync(before) ? readdirSync(before) : []
  return [room, before, ...copies.map((copy) => join(before, copy))]
    .map((folder) => flat(read(resolve(folder, name))))
    .some((text) => text.includes(said))
}
