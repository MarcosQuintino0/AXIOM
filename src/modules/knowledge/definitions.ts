import type { KnowledgeRecord } from '../../context/knowledge/index.js'
import { lineId } from '../../context/knowledge/merge.js'
import type { ContinuationAnchor } from './continuation.js'
import { normalize } from './language.js'

/** A returned hit whose own text may use a term that its source defines on another line. */
export interface DefinitionAnchor extends ContinuationAnchor {
  text: string
}

interface Definition {
  term: string
  item: KnowledgeRecord
}

/** A used term whose definition was found but not offered. The IDs are for internal counting only. */
export interface DefinitionGap {
  reason: 'ambiguous' | 'withheld'
  ids: string[]
}

export interface DefinitionContext {
  delivered: ReadonlySet<string>
  /** Tells whether a refutation or an unresolved authority prevents offering the record. */
  contested: (item: KnowledgeRecord) => boolean
}

interface Resolution {
  item?: KnowledgeRecord | undefined
  gap?: DefinitionGap
}

const wrap = String.raw`["'“”‘’*_]*`
const opening = String.raw`^\s*(?:(?:[-*•#>]+|\d+[.)])\s+)?`
const subject = String.raw`${wrap}(?:(?:os?|as?|uma?)\s+)?${wrap}(?<term>[\p{L}\p{N}][\p{L}\p{N}\s/-]{0,79}?)${wrap}\s+`
const determiner = String.raw`(?:os?|as?|uma?|tod[oa]s?|qualquer|cada)\s+`
const content = String.raw`(?=.*[\p{L}\p{N}])`

// "Um campo obrigatório" or "um direito do cliente" describes the term without saying what it is.
// A clause such as "um campo que registra a data" does, unless it only adds an obligation.
const state = String.raw`(?:obrigat[óo]ri|opciona|necess[áa]ri)`
const propertyNoun = String.raw`(?:campos?|(?:pr[ée]-?)?requisitos?|direitos?|dever(?:es)?|obrigaç(?:ão|ões)|exigências?|atributos?|parâmetros?)(?![\p{L}\p{N}])`
const stateNoun = String.raw`(?:${propertyNoun}|ite(?:m|ns)|dados?|informaç(?:ão|ões))`
const quantity = String.raw`uma?\s+(?:d[oa]s\s+)?(?:(?:simples|mer[oa]|nov[oa]|outr[oa]|importante)\s+)?`
const obligation = String.raw`(?:não\s+)?(?:dev|precis|pod|(?:é|são|fica|está)\s+${state})`
const noClause = String.raw`(?!.*\s(?:que|cuj[oa]s?|onde|qua(?:l|is))\s+(?!${obligation}))`
const property = String.raw`(?:${state}|(?:${quantity}${propertyNoun}|(?:(?:os?|as?|uma?)\s+)?${stateNoun}\s+${state})${noClause})`

// "É obrigatório" or "é o mesmo" states a property. A definition names what the term is.
const classifies = String.raw`(?:é|são)\s+(?!${property})${determiner}(?!mesm|únic|principa|respons[áa]ve)`
const explains = String.raw`(?:(?:significam?|consistem?\s+em|correspondem?\s+(?:a|à|às|aos?))|(?:é|são)\s+(?:definid|entendid)[oa]s?\s+como)\s+(?!${property})`
const named = new RegExp(`${opening}${subject}(?:${classifies}|${explains})${content}`, 'isu')

// "Entende-se por TERM a ..." and "Considera-se TERM o ...", but not "a partir de".
const introduced = new RegExp(
  `${opening}(?:entende|define|considera)-se\\s+(?:(?:por|como)\\s+)?${subject}(?:como\\s+)?(?!${property})${determiner}(?!partir)${content}`,
  'isu',
)

// These words show that the captured subject is a clause, a negation or a pronoun, not a term.
const clauseWords = new Set(
  'nao nunca nem quando se que caso este esta isto esse essa isso aquele aquela ele ela eles elas quem onde como tambem ainda sempre somente apenas talvez'.split(
    ' ',
  ),
)
const maxWords = 6
const boundary = /[.,;:!?()[\]–—\n]+/u

function compact(text: string) {
  return text.normalize('NFC').replace(/\s+/gu, ' ').trim()
}

/** Unlike `normalize`, keep operators, signs and punctuation, which can invert a definition. */
function wording({ text }: KnowledgeRecord) {
  return compact(text).toLowerCase()
}

/** Return the normalized term that a line explicitly defines at its beginning. */
function definedTerm(text: string) {
  const sentence = compact(text)
  if (sentence.endsWith('?')) return undefined
  const match = introduced.exec(sentence) ?? named.exec(sentence)
  const term = normalize(match?.groups?.term ?? '')
  const words = term.split(' ')
  const meaningful = words.length <= maxWords && /\p{L}{2}/u.test(term)
  return meaningful && !words.some((word) => clauseWords.has(word)) ? term : undefined
}

/** Match whole phrases within one clause. A longer defined term hides the shorter one inside it. */
function usedTerms(text: string, terms: Iterable<string>) {
  let body = ' ' + text.split(boundary).map(normalize).join(' | ') + ' '
  const used: string[] = []
  for (const term of [...terms].sort((left, right) => right.length - left.length)) {
    const phrase = ' ' + term + ' '
    if (!body.includes(phrase)) continue
    used.push(term)
    body = body.replaceAll(phrase, ' | ')
  }
  return used
}

function managed({ id, source, line }: Pick<KnowledgeRecord, 'id' | 'source' | 'line'>) {
  return id === lineId(source, line)
}

function matchedDirectly({ kind, via }: DefinitionAnchor) {
  const relation = via?.relation ?? 'equivalent'
  return (kind === 'rule' || kind === 'document') && relation === 'equivalent'
}

// Equality with a current anchor also proves that the definition is in force.
const scope = ['source', 'origin', 'kind', 'version', 'validFrom', 'validTo'] as const

function sameScope(anchor: DefinitionAnchor, item: KnowledgeRecord) {
  return scope.every((field) => item[field] === anchor[field])
}

function collect(items: KnowledgeRecord[], anchors: DefinitionAnchor[]) {
  const sources = new Set(anchors.map((anchor) => anchor.source))
  const found: Definition[] = []
  for (const item of items) {
    if (item.stale || !sources.has(item.source) || !managed(item)) continue
    const term = definedTerm(item.text)
    if (term) found.push({ term, item })
  }
  return found
}

function gap(reason: DefinitionGap['reason'], items: KnowledgeRecord[]): Resolution {
  return { gap: { reason, ids: items.map(({ id }) => id) } }
}

/**
 * One contested record withholds the whole term, because an identical copy or a rival would hide
 * the dispute. Otherwise, different wordings are ambiguous. Wordings already delivered are visible
 * to the reader, so they need neither a second copy nor a warning.
 */
function resolve(rivals: Definition[], { delivered, contested }: DefinitionContext): Resolution {
  const items = rivals.map(({ item }) => item).sort((left, right) => left.line - right.line)
  const missing = items.filter(({ id }) => !delivered.has(id))
  const blocked = missing.filter(contested)
  if (blocked.length) return gap('withheld', blocked)
  const visible = new Set(items.filter(({ id }) => delivered.has(id)).map(wording))
  const unseen = missing.filter((item) => !visible.has(wording(item)))
  if (!unseen.length) return {}
  if (new Set(items.map(wording)).size > 1) return gap('ambiguous', unseen)
  const plain = items.find((item) => !item.claim && !item.derivedFrom?.length)
  return plain ? { item: plain } : gap('withheld', unseen)
}

/**
 * Find the single explicit definition of each term used by a directly matched, file-managed rule
 * or document. Only lines of the same source, origin, version and validity can define a term, and
 * the terms of a definition found here are not followed. Each term is resolved once per scope, no
 * matter how many hits use it, and yields either a definition or at most one gap.
 */
export function explicitDefinitions(
  items: KnowledgeRecord[],
  hits: DefinitionAnchor[],
  context: DefinitionContext,
) {
  const anchors = hits.filter((hit) => matchedDirectly(hit) && managed(hit))
  const definitions = collect(items, anchors)
  const resolved = new Map<string, Resolution & { anchor: string }>()
  for (const anchor of anchors) {
    const local = definitions.filter(({ item }) => sameScope(anchor, item))
    const byTerm = Map.groupBy(local, ({ term }) => term)
    for (const term of usedTerms(anchor.text, byTerm.keys())) {
      const key = JSON.stringify([...scope.map((field) => anchor[field]), term])
      if (resolved.has(key)) continue
      resolved.set(key, { ...resolve(byTerm.get(term) ?? [], context), anchor: anchor.id })
    }
  }
  const outcomes = [...resolved.values()]
  return {
    found: outcomes.flatMap(({ item, anchor }) => (item ? [{ item, anchor }] : [])),
    gaps: outcomes.flatMap((outcome) => (outcome.gap ? [outcome.gap] : [])),
  }
}
