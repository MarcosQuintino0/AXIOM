/**
 * Each version of the product has its own map, and the same check keeps its name in all of them. A
 * test written for one version only counts in another when it checks exactly the same thing there.
 */
import { isDefined, isEquivalent, type Stated, testFiles } from './match-rules.js'
import type { Case, CoverageMap } from './model.js'

/** Maps of the other versions of the product. */
export interface OtherVersions {
  maps: readonly CoverageMap[]
  /** Whether some saved map could not be read, so nobody knows what its tests checked. */
  damaged: boolean
}

const stated = (map: CoverageMap, item: Case): Stated => ({
  item,
  rule: map.rules.find((rule) => rule.id === item.rule),
})

/** The case of another version. One that left that map is still in the decision about it. */
function namesake(map: CoverageMap, id: string): Stated | undefined {
  const item = map.cases.find((entry) => entry.id === id)
  if (item) return stated(map, item)
  for (const { status, cases, current } of map.decisions) {
    const left = status === 'accepted' && cases.findLast((entry) => entry.id === id)
    if (!left) continue
    const { rule } = stated(map, left)
    return { item: left, rule: rule && { ...rule, text: current } }
  }
  return undefined
}

/** Whether a test, as it is now, is known to check this case. */
function isTrusted(
  next: Stated,
  [file, digest]: readonly [string, string],
  others: OtherVersions,
  existing: boolean,
) {
  const { id } = next.item
  const known = others.maps.flatMap((map) => {
    const old = namesake(map, id)
    if (!old) return []
    return [
      {
        same: isEquivalent(old, next),
        credited: old.item.outdated?.[file] !== digest,
        seen: testFiles(map, id).some(([name, value]) => name === file && value === digest),
      },
    ]
  })
  // Without another version to compare, the mark in the title is the only sign there is.
  if (!known.length)
    return (
      !others.damaged ||
      (existing && !!next.item.outdated?.[file] && next.item.outdated[file] !== digest)
    )
  // A version that read this same file knows more than one that only has the case.
  const seen = known.filter((entry) => entry.seen)
  if (existing && !seen.length) return true
  if (seen.some(({ same, credited }) => credited && !same)) return false
  return (seen.length ? seen : known).some(({ same, credited }) => credited && same)
}

/**
 * Remove the credit that new cases would take from tests of another version. Nothing else comes
 * from the other maps, which are only read. The credit returns when the test file changes.
 */
export function distrustVersions(
  map: CoverageMap,
  before: ReadonlySet<string>,
  read: () => OtherVersions,
  previous?: ReadonlyMap<string, string>,
) {
  const found = map.cases.flatMap((item) => {
    if (!isDefined(item)) return []
    const files = testFiles(map, item.id).filter(
      ([file, digest]) => !before.has(item.id) || (previous && previous.get(file) !== digest),
    )
    return files.length ? [{ item, files }] : []
  })
  if (!found.length) return
  const others = read()
  const lost = new Map(
    found.map(({ item, files }) => {
      const next = stated(map, item)
      return [
        item.id,
        files.filter((entry) => !isTrusted(next, entry, others, before.has(item.id))),
      ]
    }),
  )
  map.cases = map.cases.map((item) => {
    const files = lost.get(item.id) ?? []
    if (!files.length) return item
    return { ...item, outdated: { ...item.outdated, ...Object.fromEntries(files) } }
  })
}
