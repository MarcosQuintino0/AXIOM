/** Regular Portuguese and English plural endings, applied to normalized words without accents. */
const endings: [RegExp, string[]][] = [
  [/[ao]es$/, ['ao']],
  [/ais$/, ['al']],
  [/eis$/, ['el', 'il']],
  [/ois$/, ['ol']],
  [/uis$/, ['ul']],
  [/(?<=[^aeiou])is$/, ['il']],
  [/ns$/, ['m']],
  [/(?<=[hrsxz])es$/, ['']],
  [/ies$/, ['y']],
  [/(?<!s)s$/, ['']],
]

// Short words collide too often once accents are gone, such as "país" and the plural of "pai".
const minimumLength = 5
const contractions = new Set(['da', 'das', 'do', 'dos'])
const articles = new Set(['a', 'as', 'o', 'os', 'um', 'uma', 'uns', 'umas', 'the', 'an'])

function singulars(word: string) {
  if (word.length < minimumLength || !/^\p{L}+$/u.test(word)) return []
  const forms = endings.flatMap(([ending, replacements]) =>
    ending.test(word) ? replacements.map((value) => word.replace(ending, value)) : [],
  )
  return [...new Set(forms)]
}

/**
 * Fold plurals only when exactly one singular form is attested in the supplied normalized texts.
 * A guessed or ambiguous singular leaves the word unchanged.
 */
export function inflector(texts: Iterable<string>) {
  const attested = new Set<string>()
  for (const text of texts) for (const word of text.split(' ')) attested.add(word)
  const known = new Map<string, string>()
  function fold(word: string) {
    if (contractions.has(word)) return 'de'
    const cached = known.get(word)
    if (cached !== undefined) return cached
    const [form, ...others] = singulars(word).filter((candidate) => attested.has(candidate))
    const folded = form === undefined || others.length ? word : form
    known.set(word, folded)
    return folded
  }
  return (text: string) => text.split(' ').map(fold).join(' ')
}

/** Return the first index after a match, or undefined for a miss. */
export function matchEnd(text: string[], phrase: string[], start: number) {
  let position = start
  for (const [index, word] of phrase.entries()) {
    while (index > 0 && text[position] !== word && articles.has(text[position] ?? '')) position++
    if (text[position] !== word) return undefined
    position++
  }
  return position
}

/** Find a phrase at word boundaries. The text may insert articles, but no other word, inside it. */
export function mentions(text: string[], phrase: string[]) {
  return phrase.length > 0 && text.some((_, start) => matchEnd(text, phrase, start) !== undefined)
}
