/*
 * Rules of the documentation that speak of the changed code. They are shown after the opinion, and
 * only the ones that the investigator did not cite, so that the ticket words never decide alone.
 */
import { readdirSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'

import { approvedOnly, isStale } from '../knowledge-text.js'
import type { Change } from './changes.js'
import { readText } from './copies.js'
import { document } from './file-kinds.js'
import { rank, roots } from './words.js'

export interface Rule {
  file: string
  line: number
  title: string
  text: string
}

/** What each file of the Acervo has. It points to the rules and is not one of them. */
const index = '_indice.md'
const notRule =
  /(?:^|\/)(?:changelog|license|licence|code_of_conduct|contributing|security|authors|notice|third[-_]party|agents|claude|gemini|skill)[^/]*$/i
const ignored = new Set(['node_modules', 'vendor', 'dist', 'build', 'target'])

function* files(folder: string): Generator<string> {
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    // Folders such as .github and .agents instruct who develops, and not how the product works.
    if (ignored.has(entry.name) || entry.name.startsWith('.') || entry.isSymbolicLink()) continue
    const path = join(folder, entry.name)
    if (entry.isDirectory()) yield* files(path)
    else if (document.test(entry.name) && entry.name !== index) yield path
  }
}

/** Paragraphs of one document, each one with the title above it. */
export function paragraphs(text: string, file: string): Rule[] {
  const found: Rule[] = []
  let title = ''
  let block: string[] = []
  let start = 1
  const flush = () => {
    const content = block.join('\n').trim()
    if (content.length > 30) found.push({ file, line: start, title, text: content })
    block = []
  }
  for (const [index, line] of text.split('\n').entries()) {
    const heading = line.match(/^#{1,6}\s+(.+)$/)?.[1]
    if (heading || !line.trim()) flush()
    if (heading) title = heading.trim()
    else if (line.trim()) {
      if (!block.length) start = index + 1
      block.push(line)
    }
  }
  flush()
  return found
}

/** In the code, rules live in a folder of documentation. A README explains how to build. */
const documented =
  /(?:^|\/)(?:docs?|documentation|documentacao|specs?|requirements|requisitos|rules|regras|manual|wiki|features?)\/|\.feature$/i

/** Every paragraph of the Acervo and of the documentation that lives beside the code. */
export const readRules = (repositories: readonly string[], knowledge: readonly string[]): Rule[] =>
  [...repositories, ...knowledge].flatMap((folder) =>
    [...files(folder)]
      .map((path) => ({ path, name: relative(folder, path).replaceAll('\\', '/') }))
      .filter(({ name }) => !notRule.test(name))
      .filter(({ name }) => knowledge.includes(folder) || documented.test(name))
      .flatMap(({ path, name }) => {
        const text = readText(path)
        return paragraphs(knowledge.includes(folder) ? approvedOnly(text) : text, name)
      }),
  )

/** One line for each file of the Acervo, so that the investigator opens only the one it needs. */
export function writeIndex(folder: string) {
  const lines = [...files(folder)].map((path) => {
    const titles = readText(path)
      .split(/^(?=#{1,6}\s)/m)
      .flatMap((part) => {
        const title = /^#{1,6}\s+(.+)/.exec(part)?.[1]
        return title ? [title.trim() + (isStale(part) ? ' (vencida)' : '')] : []
      })
    return `- \`acervo/${relative(folder, path).replaceAll('\\', '/')}\`: ${titles.join(' · ')}`
  })
  writeFileSync(join(folder, index), ['# Índice do Acervo', '', ...lines, ''].join('\n'))
}

/** Only the words, so that a quote matches through line breaks and punctuation. */
export const flat = (text: string) => (text.toLowerCase().match(/[\p{L}\d]+/gu) ?? []).join(' ')

/** A rule was cited when one of its sentences is in the opinion or in the tests. */
function cited({ text }: Rule, work: string) {
  const said = flat(work)
  return text
    .split(/[.\n]/)
    .map(flat)
    .some((sentence) => sentence.split(' ').length >= 5 && said.includes(sentence))
}

/** What the changed code speaks of, together with the words of the investigator. */
function wantedWords(changes: readonly Change[], work: string) {
  const wanted = new Map<string, number>()
  const add = (text: string, weight: number, most: number) => {
    for (const root of roots(text))
      wanted.set(root, Math.min(most, (wanted.get(root) ?? 0) + weight))
  }
  for (const { file, functions, test, generated } of changes)
    if (!test && !generated) add(`${file} ${functions.join(' ')}`, 0.4, 0.8)
  add(work, 0.3, 1)
  return wanted
}

const shown = 8

/** Rules linked to the delivery that the work of the investigator does not mention. */
export function missingRules(
  rules: readonly Rule[],
  changes: readonly Change[],
  work: string,
): { rules: Rule[]; others: number } {
  const order = rank(
    rules.map(({ title, text }) => `${title}\n${text}`),
    wantedWords(changes, work),
  )
  const best = order[0]?.score ?? 0
  const near = order.filter(({ score }) => score >= best * 0.45).map(({ index }) => rules[index]!)
  const missing = near.filter((rule) => !cited(rule, work))
  return { rules: missing.slice(0, shown), others: Math.max(0, missing.length - shown) }
}
