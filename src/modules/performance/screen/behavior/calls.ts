import { routeOf } from '../../shared/routes.js'
import type { ChamadaEsperada } from '../script-extras.js'
import type { SituationReading } from './types.js'

type Text = { original: string; alterada: string }

export interface CallComparison {
  refused?: Text
  declared?: Text
  /** How many or which calls changed, or more of them now run at once. */
  changed: boolean
  unstable: string[]
  /** Declarations that happened exactly here. */
  matched: ChamadaEsperada[]
}

const pathOf = (key: string) => key.split('?')[0]!

const counts = (keys: readonly string[]) => {
  const map = new Map<string, number>()
  for (const key of keys) map.set(key, (map.get(key) ?? 0) + 1)
  return map
}

const queryOf = (key: string): string[] => key.split('?')[1]?.split('&') ?? []

const nameOf = (part: string) => part.split('=')[0]!

/** The distinct values each query parameter of each path had in one reading. */
function parameters(keys: readonly string[]): Map<string, Set<string>> {
  const found = new Map<string, Set<string>>()
  for (const key of keys)
    for (const part of queryOf(key)) {
      const id = `${pathOf(key)}?${nameOf(part)}`
      found.set(id, (found.get(id) ?? new Set()).add(part))
    }
  return found
}

/**
 * Query parameters, as "path?name", whose values differ between the two readings of the original,
 * such as a timestamp. Only they are left out; the others are still compared.
 */
function volatileParameters(first: readonly string[], second: readonly string[]): Set<string> {
  const [once, again] = [parameters(first), parameters(second)]
  const equal = (left = new Set<string>(), right = new Set<string>()) =>
    left.size === right.size && [...left].every((value) => right.has(value))
  return new Set(
    [...once.keys(), ...again.keys()].filter((id) => !equal(once.get(id), again.get(id))),
  )
}

function without(key: string, loose: ReadonlySet<string>): string {
  const path = pathOf(key)
  const kept = queryOf(key).filter((part) => !loose.has(`${path}?${nameOf(part)}`))
  return kept.length ? `${path}?${kept.join('&')}` : path
}

/** Keys whose count in the changed version is outside what the original did. */
function differing(first: string[], second: string[], changed: string[]): string[] {
  const [a, b, c] = [counts(first), counts(second), counts(changed)]
  return [...new Set([...a.keys(), ...b.keys(), ...c.keys()])].filter((key) => {
    const [x, y, z] = [a.get(key) ?? 0, b.get(key) ?? 0, c.get(key) ?? 0]
    return z < Math.min(x, y) || z > Math.max(x, y)
  })
}

const literal = (text: string) => text.replace(/[.*+?^$()|[\]\\{}]/g, '\\$&')

/** `{id}`, or any other name in braces, stands for one part of the path. */
function samePath(rule: string, path: string): boolean {
  const pattern = rule
    .split(/\{[^}/]*\}/)
    .map(literal)
    .join('[^/?]+')
  return new RegExp(`^${pattern}$`).test(path)
}

/** A rule without a query accepts any query; with one, the query must be the same. */
function matching(rule: string, key: string): boolean {
  const query = rule.indexOf('?')
  if (query < 0) return samePath(rule, pathOf(key))
  const own = key.indexOf('?')
  return own >= 0 && key.slice(own) === rule.slice(query) && samePath(pathOf(rule), pathOf(key))
}

function routeOfKey(key: string): string {
  const [method = '', path = ''] = pathOf(key).split(' ')
  return routeOf(method, path)
}

/** True when the declaration says exactly what happened to this call. */
function exact(item: ChamadaEsperada, original: string[], changed: string[]): boolean {
  const before = original.filter((key) => matching(item.chamada, key))
  const after = changed.filter((key) => matching(item.chamada, key))
  return (
    before.length === item.de &&
    after.length === item.para &&
    after.every((key) => before.includes(key) || item.de === 0)
  )
}

/** Addresses are never cut: the reader copies them into the script. */
const summary = (keys: string[], all: readonly string[]) => {
  const total = counts(all)
  const rest = keys.length - 4
  const shown = keys.slice(0, 4).map((key) => `${key}: ${total.get(key) ?? 0} vez(es)`)
  return [...shown, ...(rest > 0 ? [`e mais ${rest} endereço(s)`] : [])].join('; ')
}

type Lists = { original: string[]; changed: string[] }

/** The `chamadas_esperadas` entries that would accept these differences, ready to be copied. */
function suggestions(different: readonly string[], lists: Lists): string[] {
  const routes = [...new Set(different.map(routeOfKey))].slice(0, 4)
  return routes.flatMap((chamada) => {
    const count = (keys: string[]) => keys.filter((key) => matching(chamada, key)).length
    const item = { chamada, de: count(lists.original), para: count(lists.changed) }
    if (item.de === item.para || !exact(item, lists.original, lists.changed)) return []
    return [`{ "chamada": "${chamada}", "de": ${item.de}, "para": ${item.para} }`]
  })
}

function classify(
  different: string[],
  lists: Lists,
  declared: readonly ChamadaEsperada[],
): Pick<CallComparison, 'refused' | 'declared' | 'matched'> {
  const matched = declared.filter(
    (item) =>
      different.some((key) => matching(item.chamada, key)) &&
      exact(item, lists.original, lists.changed),
  )
  const explained = (key: string) => matched.some((item) => matching(item.chamada, key))
  const text = (keys: string[]): Text => ({
    original: summary(keys, lists.original),
    alterada: summary(keys, lists.changed),
  })
  const unexplained = different.filter((key) => !explained(key))
  const accepted = different.filter(explained)
  const lines = suggestions(unexplained, lists)
  const hint = lines.length
    ? `. Se for proposital, copie em "chamadas_esperadas": ${lines.join(', ')}`
    : ''
  const refused = text(unexplained)
  return {
    matched,
    ...(unexplained.length
      ? { refused: { ...refused, alterada: (refused.alterada || 'nenhuma') + hint } }
      : {}),
    ...(accepted.length ? { declared: text(accepted) } : {}),
  }
}

type Shape = Pick<SituationReading, 'chamadas' | 'simultaneas'>

/**
 * More calls at once than either reading of the original had. Order is not looked at: calls made
 * side by side start in any order.
 */
const busier = (first: Shape, second: Shape, changed: Shape): boolean =>
  changed.simultaneas > Math.max(first.simultaneas, second.simultaneas)

/** Compare the data calls of one situation. */
export function compareCalls(
  first: Shape,
  second: Shape,
  changed: Shape,
  declared: readonly ChamadaEsperada[],
): CallComparison {
  const loose = volatileParameters(first.chamadas, second.chamadas)
  const fold = (keys: readonly string[]) => keys.map((key) => without(key, loose))
  const [a, b, c] = [fold(first.chamadas), fold(second.chamadas), fold(changed.chamadas)]
  const different = differing(a, b, c)
  return {
    ...classify(different, { original: a, changed: c }, declared),
    changed: different.length > 0 || busier(first, second, changed),
    unstable: [...loose].map((id) => id.replace(/\?(.*)$/, ' (parâmetro $1)')),
  }
}
