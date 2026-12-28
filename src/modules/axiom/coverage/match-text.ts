/**
 * What a document says around the words that an agent quoted, and whether the agent repeats it.
 * The comparison is only about words in the same order. In doubt the answer is no, because it
 * never tries to understand another way of saying the same rule.
 */
import { proseRules } from './document-rules.js'
import { type Block, type Outline, outlineOf, plain, type Statement } from './document-text.js'
import { fold } from './model.js'
import { documentStatements } from './rule-cases.js'
import type { SourceFile } from './sources.js'
import { similarity } from './words.js'

/** A document read once, for all the quotes about it. */
export interface Reading {
  file: SourceFile
  statements: Statement[]
  outline: Outline | undefined
}
export interface Evidence {
  /** Whole sentence, never only the quoted part. */
  text: string
  line: number
  section: string
  /** Why the sentence does not confirm a result. Empty when it does. */
  doubt: string
}

/** Read the sentences and the outline of one document. */
export const readingOf = (file: SourceFile): Reading => ({
  file,
  statements: documentStatements([file]),
  outline: /\.feature$/i.test(file.path) ? undefined : outlineOf(file.content),
})

const doubts = {
  repeated: 'O trecho citado aparece em mais de uma regra do documento.',
  apart: 'O trecho citado junta partes separadas, ou está em um exemplo ou comentário.',
  exception: 'Há uma exceção escrita ao lado desta frase.',
  lead: 'A frase depende do texto acima dela, que ficou fora do trecho citado.',
} as const

/** These openings need the sentence before them. */
const continues =
  /^[^\p{L}]*(?:mas|por[ée]m|contudo|todavia|entretanto|no entanto|exce(?:to|ção|ções)|com exceção|salvo|a não ser|caso contrário|n?esse caso|neste caso|el[ea]s?|isso|but|however|except|unless|otherwise|it|they)(?!\p{L})/iu

/** The point of these words does not end a sentence. */
const abbreviated =
  /(?<!\p{L})(?:\p{L}|m[áa]x|m[íi]n|ex|art|n[ºo]|sra?|dra?|etc|aprox|obs|p[áa]gs?|fig|ref|tel|n[úu]m|cap|qtde?|ltda|av)\.$/iu

/** Whole sentences that hold the quote, with the ones that depend on them. */
function sentencesWith(text: string, wanted: string) {
  const parts = text.split(/(?<=[.!?]["”)]?) (?=["“]?\p{Lu})/u)
  const joined = parts.reduce<string[]>((list, part) => {
    const open = continues.test(part) || abbreviated.test(list.at(-1) ?? '')
    if (list.length && open) list[list.length - 1] += ` ${part}`
    else list.push(part)
    return list
  }, [])
  for (let size = 1; size <= joined.length; size++)
    for (let start = 0; start + size <= joined.length; start++) {
      const found = joined.slice(start, start + size).join(' ')
      if (fold(found).includes(wanted)) return found
    }
  return text
}

/** Whether an item is only a part of the sentence above its list. */
function hasLead(blocks: readonly Block[], index: number) {
  const block = blocks[index]
  if (block?.kind !== 'item') return false
  const above = blocks
    .slice(0, index)
    .findLast((item) => item.kind !== 'item' || item.depth < block.depth)
  return !!above && above.kind !== 'heading' && /[:,]$/.test(plain(above.text))
}

/** Read one sentence as a rule in its own place, so that every sign of doubt around it counts. */
function doubtIn({ file, outline }: Reading, index: number, text: string) {
  if (!outline) return doubts.apart
  const { blocks } = outline
  const block = blocks[index]
  if (!block || hasLead(blocks, index)) return doubts.lead
  const criteria: Block = { kind: 'heading', text: 'Critérios de aceite', line: 0, depth: 6 }
  const depth = block.kind === 'item' ? block.depth : -1
  const own: Block = { kind: 'item', text, line: 0, depth }
  const { statements } = proseRules(file, {
    ...outline,
    blocks: [...blocks.slice(0, index), criteria, own, ...blocks.slice(index + 1)],
  })
  const statement = statements.find(({ line }) => line === 0)
  if (!statement) return doubts.apart
  if (statement.doubt) return statement.doubt.missing
  return fold(statement.text) === fold(plain(text)) ? '' : doubts.exception
}

/** The rule that the document states with the quoted words. */
export function evidenceOf(reading: Reading, quote: string): Evidence {
  const wanted = fold(plain(quote))
  const { outline, statements } = reading
  const hits = statements.filter(({ text }) => fold(text).includes(wanted))
  const [hit] = hits.toSorted((a, b) => a.text.length - b.text.length)
  if (hit) {
    const exact = fold(hit.text) === wanted
    const others = !exact && hits.some(({ text }) => text !== hit.text)
    const doubt = hits.find((item) => item.doubt)?.doubt?.missing
    const { text, line, section } = hit
    return { text, line, section, doubt: others ? doubts.repeated : (doubt ?? '') }
  }
  const blocks = outline?.blocks ?? []
  const index = blocks.findIndex(
    ({ kind, text }) => (kind === 'text' || kind === 'item') && fold(plain(text)).includes(wanted),
  )
  const block = blocks[index]
  if (!block) return { text: plain(quote), line: 0, section: '', doubt: doubts.apart }
  const text = sentencesWith(plain(block.text), wanted)
  const title = blocks.slice(0, index).findLast(({ kind }) => kind === 'heading')
  const section = title ? plain(title.text) : ''
  return { text, line: block.line, section, doubt: doubtIn(reading, index, text) }
}

/** Whether the document still has this whole sentence somewhere, with nothing that puts it in doubt. */
export function stillStates(reading: Reading, sentence: string) {
  const wanted = fold(sentence)
  const { text, doubt } = evidenceOf(reading, sentence)
  if (fold(text) === wanted) return !doubt
  // A longer sentence with the same words can come first. It does not answer for the exact one.
  const blocks = reading.outline?.blocks ?? []
  return blocks.some(
    (block, index) =>
      (block.kind === 'text' || block.kind === 'item') &&
      fold(sentencesWith(plain(block.text), wanted)) === wanted &&
      !doubtIn(reading, index, sentence),
  )
}

const articles = new Set(['a', 'o', 'as', 'os', 'um', 'uma', 'the', 'an'])
const contracted = new Map(
  Object.entries({ no: 'em', na: 'em', nos: 'em', nas: 'em', do: 'de', da: 'de', dos: 'de' }),
).set('das', 'de')
const denials = new Set('nao nunca jamais nem sem not never cannot without'.split(' '))
/** Words that change when or how much a rule is valid. */
const limits = new Set(
  'so somente apenas exceto salvo excecao menos mais se quando enquanto ate apos antes depois sempre todo toda todos todas qualquer cada ou acima abaixo minimo maximo pode podem deve devem precisa only except unless if when until before after always all any or may must shall should'.split(
    ' ',
  ),
)
const changes = (word: string) => denials.has(word) || limits.has(word)

/** Every word and sign that can change the meaning. Only articles are left out. */
const tokensOf = (text: string) =>
  // Without its accent, the verb "é" would look like the word "e".
  [
    ...fold(text.replaceAll(/(?<!\p{L})é(?!\p{L})/giu, 'verbo_ser')).matchAll(
      /[\p{L}_]*\d+(?:[.,:/]\d+)*\p{L}*|[\p{L}_]+|[^\s\p{L}\d.,;:!?"'“”‘’()[\]*]/gu,
    ),
  ]
    .map(([word]) => contracted.get(word) ?? word)
    .filter((word) => !articles.has(word))

/** Light form of a verb or a name, only good to compare titles. */
const stem = (word: string) => {
  const short = word.replace(/s$/, '').replace(/(?:[aei]r|[ae]m|[aeo])$/, '')
  return short.length >= 4 && !/\d/.test(word) ? short : word
}

/** Words of the rule that the claim leaves out, or nothing when it says something else. */
function leftOut(claim: readonly string[], rule: readonly string[]) {
  const missing: string[] = []
  let next = 0
  for (const word of rule)
    if (word === claim[next]) next++
    else missing.push(word)
  return claim.length && next === claim.length ? missing : undefined
}

/** Whether an expected result repeats the whole rule. Only a plain subject can be left out. */
export function repeats(expected: string, rule: string) {
  const words = tokensOf(rule)
  const missing = leftOut(tokensOf(expected), words)
  if (!missing) return false
  if (!missing.length) return true
  const [subject = ''] = missing
  const plainRule = !words.some((word) => changes(word) || /\d/.test(word))
  return plainRule && missing.length === 1 && subject === words[0]
}

/** Whether a short text only names the rule, without hiding a word that changes it. */
export function names(title: string, rule: string) {
  const missing = leftOut(tokensOf(title).map(stem), tokensOf(rule).map(stem))
  return (
    !!missing && !missing.some((word) => [...denials, ...limits].some((it) => stem(it) === word))
  )
}

const numbersOf = (text: string) => new Set(text.match(/\d+(?:[.,]\d+)*/g))
const same = (one: ReadonlySet<string>, other: ReadonlySet<string>) =>
  one.size === other.size && [...one].every((value) => other.has(value))

/** A value that the sentence does not have cannot come from the document. */
export function invents(text: string, rule: string) {
  const known = numbersOf(rule)
  return [...numbersOf(text)].some((value) => !known.has(value))
}

const accepts = /(?<!\p{L})(?:aceit|permit|liber|autoriz|accept|allow)/iu
const refuses = /(?<!\p{L})(?:recus|rejeit|bloque|imped|pro[ií]b|refus|reject|block|den(?:y|ied))/iu
/** One text accepts what the other one refuses. */
const opposite = (one: string, other: string) =>
  (accepts.test(one) && refuses.test(other)) || (refuses.test(one) && accepts.test(other))

/** Whether a text brings a value, a denial or a condition that the rule does not have. */
export function contradicts(text: string, rule: string) {
  if (invents(text, rule) || opposite(text, rule)) return true
  const words = new Set(tokensOf(rule))
  const claim = tokensOf(text)
  const denied = (list: Iterable<string>) => [...list].some((word) => denials.has(word))
  return denied(claim) !== denied(words) || claim.some((word) => changes(word) && !words.has(word))
}

const signsOf = (text: string) => new Set(tokensOf(text).filter(changes))
/** The words of a rule that say its subject, without its values and conditions. */
const subjectOf = (text: string) =>
  tokensOf(text)
    .filter((word) => !changes(word) && !/\d/.test(word))
    .join(' ')

/** Two short texts about the same thing, with the same values and conditions. */
export const alike = (one: string, other: string) =>
  similarity(one, other) >= 0.75 &&
  same(numbersOf(one), numbersOf(other)) &&
  same(signsOf(one), signsOf(other))

/** Two rules about the same subject that give other values or conditions. */
export const disagree = (one: string, other: string) =>
  similarity(subjectOf(one), subjectOf(other)) >= 0.6 &&
  (opposite(one, other) ||
    !same(numbersOf(one), numbersOf(other)) ||
    !same(signsOf(one), signsOf(other)))

const checks =
  /^(?:confir|verifi|valid|compar|certifi|garant|observ|assert|check|verify|ensure|expect)\p{L}*(?: (?:se|que|if|that))?/iu
const promises = /(?<!\p{L})(?:deve(?:m|r[áa])?|espera(?:d[oa])?|resultado|should|must)(?!\p{L})/iu

/** Steps of an agent. The result to compare always comes from the rule, never from a step. */
export function safeSteps(steps: readonly string[], rule: string) {
  const safe = steps.map((step) => {
    if (!checks.test(step) && !promises.test(step)) return step
    return names(step.replace(checks, ''), rule)
      ? step
      : 'Compare o que aconteceu com o resultado esperado.'
  })
  return safe.filter((step, index) => safe.indexOf(step) === index)
}
