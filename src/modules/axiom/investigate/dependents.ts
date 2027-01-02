/*
 * Who uses what a delivery changed, in every repository of the product. A function is found by its
 * name, and a piece of data by any spelling of its name, because a screen calls `percentDone` what
 * the server calls `percent_done`. The list is a place to look, and never says that something broke.
 */
import { type Change, isCode, isOwn, type Use } from './changes.js'
import { gitResult, gitText } from './copies.js'

export interface Dependent {
  file: string
  /** Changed names that appear in the file. */
  names: string[]
}
/** One repository at the version where the delivery is. */
interface Place {
  copy: string
  commit: string
}

/** Files that also show or keep data, although Git does not know their functions. */
const template = /\.(?:tpl|html?|svelte|astro|jsp|twig|erb|cshtml|graphql|proto)$/i
const isReader = (file: string) => (isCode(file) || template.test(file)) && isOwn(file)
const plain = (name: string) => name.replaceAll('_', '').toLowerCase()

/** A name that is almost everywhere says nothing about this change. */
const mostShare = 0.2
const fewest = 5
/** Files with less than this part of the best score only share one common name. */
const nearBest = 0.4
const shown = 10

async function grep({ copy, commit }: Place, names: readonly string[]) {
  const pattern = names.map((name) => name.replaceAll('_', '_?')).join('|')
  const options = ['-I', '-i', '-o', '-w', '-E', '--null', '--full-name']
  // It ends with 1 when nothing was found, and the list is then empty.
  const found = await gitResult(copy, 'grep', ...options, pattern, commit)
  return found.stdout
    .toString('utf8')
    .split('\n')
    .flatMap((line) => {
      const [place = '', name] = line.split('\0')
      return name ? [{ file: place.slice(commit.length + 1), name: plain(name) }] : []
    })
}

/** In each name, the files that use it. */
async function filesByName(places: readonly Place[], changes: readonly Change[]) {
  const names = new Map(changes.flatMap(({ data }) => data).map((name) => [plain(name), name]))
  const files = new Map<string, Set<string>>()
  if (!names.size) return files
  for (const place of places)
    for (const { file, name } of await grep(place, [...names.values()])) {
      const known = names.get(name)
      if (known && isReader(file)) files.set(known, (files.get(known) ?? new Set()).add(file))
    }
  return files
}

async function readersIn({ copy, commit }: Place) {
  const names = await gitText(copy, 'ls-tree', '-r', '--name-only', commit)
  return names.split('\n').filter(isReader).length
}

/** The files nearest to the change, the ones that share the rarest names first. */
export async function dependentsOf(
  places: readonly Place[],
  changes: readonly Change[],
  uses: readonly Use[],
): Promise<Dependent[]> {
  const own = changes.filter(({ test, generated }) => !test && !generated)
  const files = await filesByName(places, own)
  for (const { name, files: users } of uses) files.set(name, new Set(users.filter(isReader)))
  const sizes = await Promise.all(places.map(readersIn))
  const total = sizes.reduce((sum, size) => sum + size, 0)
  const touched = new Set(changes.map(({ file }) => file))
  const scores = new Map<string, { score: number; names: string[] }>()
  for (const [name, users] of files) {
    if (users.size > Math.max(fewest, total * mostShare)) continue
    for (const file of users) {
      const { score, names } = scores.get(file) ?? { score: 0, names: [] }
      scores.set(file, { score: score + Math.log(total / users.size), names: [...names, name] })
    }
  }
  const order = [...scores]
    .filter(([file]) => !touched.has(file))
    .toSorted(([, one], [, two]) => two.score - one.score)
  const best = order[0]?.[1].score ?? 0
  return order
    .filter(([, { score }]) => score >= best * nearBest)
    .slice(0, shown)
    .map(([file, { names }]) => ({ file, names }))
}

/** The same list for the investigator. */
export const dependentsText = (dependents: readonly Dependent[]) =>
  dependents.map(({ file, names }) => `- ${file}: ${names.slice(0, 6).join(', ')}`).join('\n')
