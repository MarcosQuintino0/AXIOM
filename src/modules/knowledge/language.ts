import type { KnowledgeRecord } from '../../context/knowledge/index.js'

const ignored = new Set(
  'a as ao aos de da das do dos e em o os no na nos nas para por um uma com como que qual the an and of to in'.split(
    ' ',
  ),
)

/** Token boundaries allow accented terms without matching prefixes of unrelated words. */
export function normalize(value: string) {
  return (
    value
      .toLowerCase()
      .normalize('NFKD')
      .replace(/\p{M}/gu, '')
      .match(/[\p{L}\p{N}]+/gu)
      ?.join(' ') ?? ''
  )
}

function contains(text: string, phrase: string) {
  return Boolean(phrase) && (' ' + text + ' ').includes(' ' + phrase + ' ')
}

export interface Expansion {
  phrase: string
  evidence: KnowledgeRecord
}

/** Use a reserved, explicit declaration in a document or rule, never infer terminology from a ticket. */
export function glossaryEntry(item: KnowledgeRecord) {
  return (item.kind === 'document' || item.kind === 'rule') && item.claim?.key.startsWith('term:')
}

/** Read both sides of a glossary entry in the normalized form used for matching. */
export function declaration(item: KnowledgeRecord) {
  if (!item.claim || !glossaryEntry(item)) return undefined
  const first = normalize(item.claim.key.slice('term:'.length))
  const second = normalize(item.claim.value)
  return first && second && first !== second ? { first, second } : undefined
}

/** Words that carry meaning in an already normalized phrase. */
export function contentWords(phrase: string) {
  return phrase.split(' ').filter((word) => word && !ignored.has(word))
}

/** Normalized content of a record that a query can match. */
export function searchable(record: KnowledgeRecord) {
  return normalize([record.text, record.claim?.key, record.claim?.value].join(' '))
}

/** Resolve one hop only. A declaration is usable only as long as its own evidence is valid. */
export function expansions(records: KnowledgeRecord[], phrase: string, conflicted: Set<string>) {
  const result: Expansion[] = []
  for (const evidence of records) {
    const entry = declaration(evidence)
    if (!entry || conflicted.has(evidence.id)) continue
    const { first, second } = entry
    if (contains(phrase, first)) result.push({ phrase: second, evidence })
    else if (contains(phrase, second)) result.push({ phrase: first, evidence })
  }
  return result
}

/** Give a complete phrase priority over partial overlap and keep the baseline identical in both modes. */
export function matcher(text: string, aliases: Expansion[]) {
  const phrase = normalize(text)
  const terms = new Set(contentWords(phrase))
  return (record: KnowledgeRecord) => {
    const body = searchable(record)
    const words = new Set(body.split(' '))
    const matched = Array.from(terms).filter((term) => words.has(term))
    const exact = terms.size > 0 && contains(body, phrase)
    const alias = aliases.find((entry) => contains(body, entry.phrase))
    const literal = terms.size ? matched.length / terms.size : 0
    const score = (exact ? 4 : 0) + literal + (alias ? 2 : 0)
    return { score, matched, alias }
  }
}
