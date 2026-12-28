/** Where a rule is checked. The strongest evidence decides, and a tie decides nothing. */
import { comparablePath } from './areas.js'
import type { Statement } from './document-text.js'
import type { Area } from './model.js'
import { mentions, nameOf, wordsOf } from './words.js'

const method = '(?:GET|POST|PUT|PATCH|DELETE)'
const between = String.raw`\s*(?:[,/|]|(?:,\s*)?(?:e|ou|and|or)\s)\s*`
const called = new RegExp(String.raw`\b(${method}(?:${between}${method})*)\s+(\/[^\s,;)]*)`, 'g')
const connected = /^\s*(?:,|(?:,\s*)?(?:e|ou|and|or))\s*$/

interface Call {
  method: string
  path: string
}

/** Operations that a text cites. The ones listed together at the start share the rule. */
function callsOf(text: string) {
  const subject: Call[] = []
  const others: Call[] = []
  let end = -1
  let listed = true
  for (const match of text.matchAll(called)) {
    const [all, names = '', address = ''] = match
    listed &&= end < 0 || connected.test(text.slice(end, match.index))
    end = match.index + all.length
    const path = address.replace(/\?.*$/, '').replace(/[.:!*_`'"”]+$/, '')
    for (const [name] of names.matchAll(new RegExp(method, 'g')))
      (listed ? subject : others).push({ method: name, path })
  }
  return { subject, others }
}

/** Names that many screens share. Alone in a sentence they are only common words. */
const generic = new Set(
  wordsOf(
    'novo nova inicio home principal geral visao lista listagem detalhe editar edicao criar resumo consulta busca pesquisa visualizar new start main list detail edit create search index view overview',
  ),
)
const isGeneric = (name: string) => wordsOf(name).every((word) => generic.has(word))

interface Screen {
  area: Area
  /** Name shown to people. */
  name: string
  /** Name that a text must have. A generic one needs the subject of its address. */
  full: string
  /** Last part of the address, when it is not a variable and says something. */
  last: string
}

const literal = (part: string) => /^[a-z]/i.test(part)

function screenOf(area: Area): Screen {
  const { name } = area
  const parts = area.path.split('/').filter(Boolean)
  const end = parts.pop() ?? ''
  const last = literal(end) ? nameOf(end.replace(/\.html?$/i, '')) : ''
  const above = parts.findLast(literal)
  const complete = above ? `${name} ${nameOf(above)}` : ''
  return { area, name, full: isGeneric(name) ? complete : name, last: isGeneric(last) ? '' : last }
}

const sameWords = (text: string, name: string) =>
  mentions(text, name) === 1 && mentions(name, text) === 1

/** Screens that a text names: by the exact name, by the longest name, or by the address. */
function named(text: string, screens: readonly Screen[], isTitle: boolean) {
  const exact = screens.filter(
    ({ name, full }) => isTitle && (sameWords(text, name) || sameWords(text, full)),
  )
  if (exact.length) return exact
  const whole = screens.filter(({ full }) => mentions(text, full) === 1)
  // "Pedidos de compra" has every word of "Pedidos", so there the shorter name is not evidence.
  const longest = whole.filter(
    ({ full }) =>
      !whole.some((other) => mentions(other.full, full) === 1 && mentions(full, other.full) < 1),
  )
  return longest.length ? longest : screens.filter(({ last }) => mentions(text, last) === 1)
}

/** Read the evidence from the strongest to the weakest, until only one screen is left. */
function screenFor(statement: Statement, areas: readonly Area[]): Area | undefined {
  const { section, parents = [], about, text, title, book = '' } = statement
  let left = areas.filter((area) => area.layer === 'frontend' && area.path).map(screenOf)
  let found = false
  const above = [section, ...parents].map((source) => ({ source, isTitle: true }))
  const file = title.replace(/\.\w+$/, '')
  const sources = [
    ...above,
    { source: about ?? text, isTitle: false },
    { source: book, isTitle: true },
    { source: file, isTitle: true },
  ]
  for (const { source, isTitle } of sources) {
    const hits = named(source, left, isTitle)
    if (!hits.length) continue
    left = hits
    found = true
    if (left.length === 1) break
  }
  return found && left.length === 1 ? left[0]?.area : undefined
}

export interface Place {
  /** Areas where the rule is checked. */
  areas: Area[]
  /** Operations that the text cites and that did not receive the rule. */
  cited: string[]
}

/** Every area where a rule is checked, and the operations that still need a person. */
export function placesOf(statement: Statement, areas: readonly Area[]): Place {
  const { subject, others } = callsOf(statement.about ?? statement.text)
  const operations = areas.filter((area) => area.layer === 'backend')
  if (!subject.length || !operations.length) {
    const area = screenFor(statement, areas)
    return { areas: area ? [area] : [], cited: [] }
  }
  const find = (call: Call) =>
    operations.find(
      (area) =>
        area.method === call.method && comparablePath(area.path) === comparablePath(call.path),
    )
  const found = new Set(subject.flatMap((call) => find(call) ?? []))
  const left = [...subject, ...others].filter((call) => {
    const area = find(call)
    return !area || !found.has(area)
  })
  const cited = [...new Set(left.map((call) => `${call.method} ${call.path}`))]
  return { areas: [...found], cited }
}

/**
 * The first area where a rule is checked. Two screens with the same evidence give none, because
 * the document does not say which one it means.
 */
export const placeOf = (statement: Statement, areas: readonly Area[]): Area | undefined =>
  placesOf(statement, areas).areas[0]
