/**
 * Which rule of the map each rule of a new reading is. A document can repeat one sentence in several
 * screens, so the cases are matched one by one and a screen never answers for another.
 */
import type { Draft } from './derive.js'
import { type Case, type CoverageMap, idOf, markerOf, type Rule } from './model.js'
import { similarity } from './words.js'

/** A rule of the new reading with some of its cases. */
export interface Found {
  rule: Rule
  cases: Case[]
}
/** What the new reading says about one rule of the map. */
export interface Match {
  twin: Rule
  cases: Case[]
  /** Confirmed cases that the sentence no longer places in their screen. */
  lost: Case[]
}
export interface Matches {
  known: Map<string, Match>
  /** What takes the place of a rule, or of the cases that it lost. */
  next: Map<string, Found>
  /** Cases that belong to no rule of the map yet, with the rule that already has their text. */
  left: (Found & { owner: string | undefined })[]
}

const likeness = 0.4

/** Cases of one rule, in the order of the map. */
export const casesOf = (cases: readonly Case[], rule: string) =>
  cases.filter((item) => item.rule === rule)
/** Whether a source or a person confirms the result of the case. */
export const isDefined = (item: Case) => item.state === 'defined'

/** What a case checks inside its rule. The case of a sentence is the screen where it is checked. */
export const slotOf = (item: Case) =>
  isDefined(item) && /^(?:rule(?::|$)|place$)/.test(item.kind) ? `rule:${item.area}` : item.kind
/** Whether the case checks a whole sentence in one screen. */
export const isSentence = (item: Case) => slotOf(item).startsWith('rule:')

/** A case with the text of its rule. */
export interface Stated {
  item: Case
  rule: Rule | undefined
}
/**
 * Whether two cases send the same thing and expect the same result, so that one test checks both.
 * A contract repeats all the limits in the text of a field, and each case only checks one of them.
 */
export function isEquivalent(old: Stated, next: Stated) {
  const [a, b] = [old.item, next.item]
  const same =
    isDefined(a) &&
    isDefined(b) &&
    [a.kind === b.kind, a.area === b.area, a.input === b.input, a.expected === b.expected].every(
      Boolean,
    )
  // The input outside a list does not say the list. Only the text of the rule does.
  const precise = next.rule?.origin === 'contract' && b.kind !== 'outside-list'
  return same && (precise || old.rule?.text === next.rule?.text)
}

/** Confirmed cases that the contract no longer gives, although it describes the field as before. */
export function withdrawn(rule: Rule, before: readonly Case[], cases: readonly Case[]) {
  if (rule.origin !== 'contract') return []
  return before.filter(
    (old) =>
      isDefined(old) &&
      old.origin === 'derived' &&
      !cases.some((item) => isEquivalent({ item: old, rule }, { item, rule })),
  )
}

/** Only a document changes the name of a rule together with its text. */
const hasStableKey = (rule: Rule) => !!rule.key && rule.origin !== 'document'
const sameRule = (rule: Rule, item: Rule) =>
  item.origin === rule.origin &&
  item.file === rule.file &&
  (hasStableKey(rule) ? item.key === rule.key : item.text === rule.text)

/** Give each case to the rule that already has it. The others stay in `free`. */
function share(map: CoverageMap, found: Found, owners: readonly Rule[]) {
  const claims = new Map<string, Case[]>(owners.map((rule) => [rule.id, []]))
  const free: Case[] = []
  for (const item of found.cases) {
    const owner = owners.find((rule) =>
      casesOf(map.cases, rule.id).some((old) => slotOf(old) === slotOf(item)),
    )
    const list = owner ? claims.get(owner.id) : free
    list?.push(item)
  }
  return { claims, free }
}

function lostOf(map: CoverageMap, rule: Rule, claimed: readonly Case[]) {
  const slots = new Set(claimed.map(slotOf))
  return casesOf(map.cases, rule.id).filter(
    (item) => isDefined(item) && isSentence(item) && !slots.has(slotOf(item)),
  )
}

/**
 * A doubt about the sentence is about every place where it was confirmed, and the cases of a
 * contract are decided together.
 */
const isWhole = ({ rule, cases }: Found, owner: Rule) =>
  !cases.some(isDefined) || rule.origin === 'contract' || owner.text !== rule.text

function matchOne(map: CoverageMap, found: Found, result: Matches) {
  const owners = map.rules
    .filter((rule) => sameRule(rule, found.rule))
    .toSorted((a, b) => Number(b.id === found.rule.id) - Number(a.id === found.rule.id))
  const [first] = owners
  if (!first) return void result.left.push({ ...found, owner: undefined })
  const twin = found.rule
  if (isWhole(found, first)) {
    for (const { id } of owners) result.known.set(id, { twin, cases: found.cases, lost: [] })
    return
  }
  const { claims, free } = share(map, found, owners)
  const none = [...claims.values()].every((list) => !list.length)
  for (const rule of owners) {
    const cases = claims.get(rule.id) ?? []
    if (cases.length || owners.length === 1 || (none && rule === first))
      result.known.set(rule.id, { twin, cases, lost: lostOf(map, rule, cases) })
  }
  const owner = owners.find(({ id }) => result.known.has(id))?.id
  if (free.length) result.left.push({ rule: twin, cases: free, owner })
}

/** How well a sentence takes the place of a rule. Zero when it cannot. */
function fitness(
  rule: Rule,
  lost: readonly Case[],
  { rule: item, cases, owner }: Matches['left'][number],
) {
  if (owner !== rule.id && (rule.origin !== 'document' || item.origin !== 'document')) return 0
  if (item.file !== rule.file) return 0
  const value = similarity(item.text, rule.text) + (item.section === rule.section ? 0.1 : 0)
  if (value < likeness) return 0
  // The same screen is a better sign than the same words in another one.
  return value + (cases.some(({ area }) => lost.some((old) => old.area === area)) ? 0.5 : 0)
}

/** Pair the best candidates first, so that the order of the rules does not decide. */
function succeed(map: CoverageMap, result: Matches, losing: readonly Rule[]) {
  const pairs = losing
    .flatMap((rule) => {
      const lost = result.known.get(rule.id)?.lost ?? casesOf(map.cases, rule.id)
      return result.left.map((found) => ({ rule, found, value: fitness(rule, lost, found) }))
    })
    .filter(({ value }) => value > 0)
    .toSorted((a, b) => b.value - a.value)
  const taken = new Set<Found>()
  for (const { rule, found } of pairs) {
    if (taken.has(found) || result.next.has(rule.id)) continue
    taken.add(found)
    result.next.set(rule.id, found)
  }
  result.left = result.left.filter((found) => !taken.has(found))
}

/** Match a new reading with the map. `held` rules stay as they are, whatever the reading says. */
export function matchRules(map: CoverageMap, draft: Draft, held: (rule: Rule) => boolean): Matches {
  const result: Matches = { known: new Map(), next: new Map(), left: [] }
  for (const rule of draft.rules)
    matchOne(map, { rule, cases: casesOf(draft.cases, rule.id) }, result)
  const losing = map.rules.filter((rule) => {
    const match = result.known.get(rule.id)
    const confirmed = casesOf(map.cases, rule.id).some(isDefined)
    return confirmed && !held(rule) && (!match || match.lost.length > 0)
  })
  succeed(map, result, losing)
  return result
}

/**
 * Whether the last decision of the person about this sentence was to leave it. The same words in
 * another screen are another rule, so the screen narrows the search when it is known.
 */
export function isSuperseded(map: CoverageMap, rule: Rule, area?: string) {
  const [last] = map.decisions
    .filter(
      (entry) =>
        entry.status === 'accepted' &&
        entry.file === rule.file &&
        entry.current !== entry.proposal &&
        (entry.current === rule.text || entry.proposal === rule.text) &&
        (area === undefined || entry.cases.some((item) => item.area === area)),
    )
    .toSorted((a, b) => (b.decided ?? '').localeCompare(a.decided ?? ''))
  return last?.current === rule.text
}

/** Name of a proposal. The same text needs the reason, because it can come back for another one. */
export function proposalKey(rule: Rule, next: Found | undefined) {
  const same = next?.rule.text === rule.text
  const nameOf = (item: Case) =>
    [
      `${item.kind}@${item.area}`,
      ...(rule.origin === 'contract' && isDefined(item) ? [item.input, item.expected] : []),
    ].join('\n')
  const reason = same ? next.cases.map(nameOf).toSorted() : []
  return idOf('k', rule.id, next?.rule.text ?? '', ...reason)
}

/** Start of a finding that no agent wrote. */
export const readingMark = 'Leitura das fontes, sem IA: '

/** Why a rule waits for a decision, when the two texts alone would not say it. */
export function reasonOf(map: CoverageMap, draft: Draft, rule: Rule, next: Found | undefined) {
  if (!next && casesOf(map.cases, rule.id).some((item) => item.origin === 'agent'))
    return `${readingMark}a frase citada pela IA saiu do documento, mudou ou ganhou uma dúvida. Confira o texto atual.`
  if (next?.rule.text !== rule.text) return ''
  const gone = withdrawn(rule, casesOf(map.cases, rule.id), next.cases)
  if (gone.length)
    return `${readingMark}a descrição é a mesma, mas o contrato não confirma mais: ${gone.map(({ title }) => title).join('; ')}. Se aceitar, o que não vale mais sai do mapa.`
  const doubt = next.cases.find((item) => !isDefined(item) && item.kind !== 'mention')
  if (doubt && !next.cases.some(isDefined))
    return `${readingMark}a frase é a mesma, mas não confirma mais o resultado. ${doubt.missing}`
  const names = next.cases.flatMap(
    (item) => [...draft.areas, ...map.areas].find((area) => area.id === item.area)?.name ?? [],
  )
  return `${readingMark}a frase é a mesma, mas agora vale em ${[...new Set(names)].join(', ')}.`
}

/** Files whose tests carry the mark of a case or have a confirmed link, with their digest. */
export function testFiles(map: CoverageMap, id: string) {
  const mark = markerOf(id).toLowerCase()
  const linked = new Set(
    map.links.flatMap((link) =>
      link.case === id && link.status === 'reviewed' ? [`${link.file}\n${link.title}`] : [],
    ),
  )
  return map.tests.flatMap(({ file, title, digest }) =>
    title.toLowerCase().includes(mark) || linked.has(`${file}\n${title}`)
      ? [[file, digest] as const]
      : [],
  )
}

/** Whether the person already decided to leave the rule that had this name. */
export const wasDecided = (map: CoverageMap, rule: string) =>
  map.decisions.some((entry) => entry.rule === rule && entry.status === 'accepted')
