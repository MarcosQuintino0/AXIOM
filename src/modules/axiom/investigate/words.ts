/** Words of a text in a form that joins singular, plural, verb and the names used in code. */

const common = new Set(
  'para como com que uma por dos das nos nas não sim mais menos quando onde este esta isso esse essa pelo pela seu sua the and for with that this from are was not but you your can will has have when where which true false null none undefined return const func function string int bool error err nil self data value type name test'.split(
    ' ',
  ),
)

/** Short roots of the words of a text. `getUserEmail` and `user_email` have the same ones. */
export function roots(text: string): string[] {
  return (
    text
      .replaceAll(/([\p{Ll}\d])(\p{Lu})/gu, '$1 $2')
      .normalize('NFD')
      .replaceAll(/\p{Mn}/gu, '')
      .toLowerCase()
      .match(/[a-z]{3,}/g) ?? []
  )
    .filter((word) => !common.has(word))
    .map((word) => word.slice(0, 6))
}

/** Order texts by how much they speak of the wanted words. A rare word weighs more. */
export function rank(texts: readonly string[], wanted: ReadonlyMap<string, number>) {
  const bags = texts.map((text) => {
    const bag = new Map<string, number>()
    for (const root of roots(text)) bag.set(root, (bag.get(root) ?? 0) + 1)
    return bag
  })
  const size = (bag: Map<string, number>) =>
    [...bag.values()].reduce((sum, count) => sum + count, 0)
  const average = bags.reduce((sum, bag) => sum + size(bag), 0) / (bags.length || 1) || 1
  const rarity = new Map(
    [...wanted.keys()].map((word) => {
      const holders = bags.filter((bag) => bag.has(word)).length
      return [word, Math.log(1 + (bags.length - holders + 0.5) / (holders + 0.5))]
    }),
  )
  const scores = bags.map((bag, index) => {
    let score = 0
    for (const [word, weight] of wanted) {
      const count = bag.get(word)
      if (count)
        score +=
          (weight * (rarity.get(word) ?? 0) * count * 2.2) /
          (count + 1.2 * (0.25 + (0.75 * size(bag)) / average))
    }
    return { index, score }
  })
  return scores.filter(({ score }) => score > 0).toSorted((one, two) => two.score - one.score)
}
