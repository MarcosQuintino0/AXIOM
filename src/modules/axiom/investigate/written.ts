/** Where a rule was already written before the delivery. */
import { existsSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { approvedOnly } from '../knowledge-text.js'
import { contains, readText } from './copies.js'
import { document } from './file-kinds.js'
import { flat } from './rules.js'

const comments = /\/\*[^]*?\*\/|<!--[^]*?-->|"""[^]*?"""|'''[^]*?'''|^\s*(?:\/\/|#|\*).*$/gm
/** Files whose whole content, except the comments, is what the product says. */
const phrases = /\.(?:properties|ya?ml|ftl|strings)$/i

/** What the product says by itself: texts between quotes or tags, and never a comment or a name. */
function spoken(code: string) {
  const plain = code.replaceAll(comments, ' ')
  const said = /"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'|`([^`]*)`/g
  const quoted = [...plain.matchAll(said)].map((it) => it[1] ?? it[2] ?? it[3] ?? '')
  const shown = [...plain.matchAll(/>([^<>{}]+)(?=[<{])/g)].map((it) => it[1]!)
  return [...quoted, ...shown].join(' ')
}

function saidBy(path: string) {
  const text = readText(path)
  if (document.test(path)) return text
  return phrases.test(path) ? text.replaceAll(comments, ' ') : spoken(text)
}

/** `docs/rules.md:3`, `docs/rules.md:3-4` and `docs/rules.md#L3` are all the same file. */
const withoutLines = (source: string) => source.replace(/[:#]L?\d+(?:-L?\d+)?$/, '')

/**
 * Whether one sentence is in the documentation or in a text of the previous version, or in an
 * approved rule of the Acervo. A comment explains the code, which may be exactly what is wrong.
 */
export function wasWritten(room: string, source: string, sentence: string) {
  const said = flat(sentence)
  if (said.split(' ').length < 3) return false
  const name = withoutLines(source.replace(/^\/?(?:codigo|anterior|entregue)\//, ''))
  const [before, acervo] = [join(room, 'anterior'), join(room, 'acervo')]
  const read = (path: string) => {
    if (!existsSync(path) || !statSync(path).isFile()) return ''
    if (contains(acervo, path)) return approvedOnly(readText(path))
    return contains(before, path) ? saidBy(path) : ''
  }
  const copies = existsSync(before) ? readdirSync(before) : []
  return [room, before, acervo, ...copies.map((copy) => join(before, copy))]
    .map((folder) => flat(read(resolve(folder, name))))
    .some((text) => text.includes(said))
}
