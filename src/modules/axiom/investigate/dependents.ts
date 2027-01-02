/*
 * Who uses what a delivery changed, in every repository of the product. A function is found by its
 * name, and a piece of data by any spelling of its name, because a screen calls `percentDone` what
 * the server calls `percent_done`. The list is a place to look, and never says that something broke.
 */
import { type Change, placeOf, type Use } from './changes.js'
import { gitText } from './copies.js'
import { hasData, isProduct } from './file-kinds.js'
import { linesWith } from './grep.js'

export interface Dependent {
  /** With the repository before it, as in `web/src/a.ts`. */
  file: string
  /** Changed names that appear in the file. */
  names: string[]
}
export interface Dependents {
  dependents: Dependent[]
  /** What also shares a name and stayed out of the list, the nearest first. */
  others: string[]
  /** How many of them are near to the change, or share a name that few files use. */
  close: number
}
/** One repository at the version where the delivery is. */
interface Place {
  short: string
  copy: string
  commit: string
}

const isReader = (file: string) => hasData(file) && isProduct(file)
/** `percent_done` and `percentDone`, and never a word that only has the same letters. */
const joined = /_|[a-z\d][A-Z]/
const plain = (name: string) => name.replaceAll('_', '').toLowerCase()

/** A name that is almost everywhere says nothing about this change. */
const mostShare = 0.2
/** With so few files, each one may be the only place that uses the name. */
const few = 5
/** Files with less than this part of the best score only share common names. */
const nearBest = 0.4
/** With more than this, nobody would open each one. */
const mostDependents = 20

/** In each name, the files that use it. */
async function filesByName(places: readonly Place[], changes: readonly Change[]) {
  const names = new Map(changes.flatMap(({ data }) => data).map((name) => [plain(name), name]))
  const files = new Map<string, Set<string>>()
  const patterns = [...names.values()].map((name) => name.replaceAll('_', '_?'))
  for (const { short, copy, commit } of places)
    for (const line of await linesWith(copy, commit, patterns, '-i', '-o', '--null')) {
      const [file = '', found = ''] = line.split('\0')
      const name = joined.test(found) ? names.get(plain(found)) : undefined
      if (name && isReader(file)) add(files, name, placeOf({ repository: short, file }))
    }
  return files
}
const add = (files: Map<string, Set<string>>, name: string, file: string) =>
  void files.set(name, (files.get(name) ?? new Set()).add(file))

async function readersIn({ copy, commit }: Place) {
  const names = await gitText(copy, 'ls-tree', '-r', '--name-only', commit)
  return names.split('\n').filter(isReader).length
}

/** `fewest` is how many files use the rarest of its names. */
type Found = Dependent & { score: number; fewest: number }

/** In a list with the nearest first. */
const isNear = ({ score, fewest }: Found, [best]: readonly Found[]) =>
  fewest <= few || score >= (best?.score ?? 0) * nearBest

/**
 * The places to look: first the only readers of a name, then some readers of each name, from the
 * rarest to the most common, and then who shares the most. `order` has the nearest first.
 */
function chosen(order: readonly Found[]) {
  const near = order.filter((it) => isNear(it, order))
  const names = [...new Set(order.flatMap((it) => it.names))]
  const readers = names
    .map((name) => order.filter((it) => it.names.includes(name)))
    .toSorted((one, two) => one.length - two.length)
    .flatMap((files) => files.slice(0, few))
  return [...new Set([...near.filter(({ fewest }) => fewest <= few), ...readers, ...near])].slice(
    0,
    mostDependents,
  )
}

/** The files nearest to the change, the ones that share the rarest names first. */
export async function dependentsOf(
  places: readonly Place[],
  changes: readonly Change[],
  uses: readonly Use[],
): Promise<Dependents> {
  const own = changes.filter(({ test, generated }) => !test && !generated)
  const files = await filesByName(places, own)
  for (const { name, files: users } of uses)
    for (const file of users.filter(isReader)) add(files, name, file)
  const sizes = await Promise.all(places.map(readersIn))
  const total = sizes.reduce((sum, size) => sum + size, 0)
  const touched = new Set(changes.map(placeOf))
  const found = new Map<string, Found>()
  for (const [name, users] of files) {
    if (users.size > Math.max(few, total * mostShare)) continue
    for (const file of users) {
      if (touched.has(file)) continue
      const known = found.get(file) ?? { file, names: [], score: 0, fewest: users.size }
      found.set(file, {
        file,
        names: [...known.names, name],
        score: known.score + Math.log(total / users.size),
        fewest: Math.min(known.fewest, users.size),
      })
    }
  }
  const order = [...found.values()].toSorted((one, two) => two.score - one.score)
  const listed = chosen(order)
  const left = order.filter((it) => !listed.includes(it))
  const isClose = (it: Found) => isNear(it, order) || it.fewest <= mostDependents
  const close = left.filter(isClose)
  return {
    dependents: listed.map(({ file, names }) => ({ file, names })),
    others: [...close, ...left.filter((it) => !isClose(it))].map(({ file }) => file),
    close: close.length,
  }
}

/** The same list for the investigator. */
export function dependentsText({ dependents, others }: Dependents) {
  const more = others.length > few ? ` e mais ${others.length - few} arquivos` : ''
  return [
    ...dependents.map(({ file, names }) => `- ${file}: ${names.slice(0, 6).join(', ')}`),
    ...(others.length
      ? [`- com um nome mais comum: ${others.slice(0, few).join(', ')}${more}`]
      : []),
  ].join('\n')
}
