/**
 * A new reading meets what the map already knew. A confirmed expectation never changes here: when
 * its source says something else, the old one stays and a decision waits for the person.
 */
import { type Draft, silentAreas, unplacedArea } from './derive.js'
import {
  casesOf,
  type Found,
  isDefined,
  isEquivalent,
  isSentence,
  isSuperseded,
  type Match,
  type Matches,
  matchRules,
  proposalKey,
  reasonOf,
  slotOf,
  type Stated,
  testFiles,
  wasDecided,
  withdrawn,
} from './match-rules.js'
import { type Area, type Case, type CoverageMap, type Decision, idOf, type Rule } from './model.js'
import { definedCase, doubtCase } from './rule-cases.js'

export interface MergeResult {
  added: number
  removed: number
  decisions: string[]
}

/** Whether a sentence that an agent quoted is still in its document. */
export type Holds = (file: string, text: string) => boolean

interface Work {
  map: CoverageMap
  draft: Draft
  now: string
  matches: Matches
  /** Rules that this reading cannot change. */
  held: (rule: Rule) => boolean
  /** Questions that a person already answered. */
  answered: ReadonlySet<string>
  rules: Rule[]
  cases: Case[]
  decisions: string[]
}

/** Put a case in a rule. A case that moved keeps its name, so the usual one can be taken. */
function adopt({ cases }: CoverageMap, item: Case, rule: string): Case {
  const id = idOf('c', rule, item.kind)
  const taken = cases.some(
    (other) => other.id === id && (other.rule !== rule || slotOf(other) !== slotOf(item)),
  )
  return { ...item, rule, id: taken ? idOf('c', id, slotOf(item)) : id }
}

/** Tests that already carry the name of a case lose credit until their files change. */
function distrust(map: CoverageMap, item: Case, files: (readonly [string, string])[] = []): Case {
  const marks = [...files, ...testFiles(map, item.id)]
  if (!marks.length) return item
  return { ...item, outdated: { ...item.outdated, ...Object.fromEntries(marks) } }
}

/** A sentence that the person left never comes back as a confirmed result by itself. */
function guarded({ map, draft }: Work, rule: Rule, cases: readonly Case[]): Case[] {
  return cases.map((item) => {
    if (!isDefined(item)) return item
    const area = [...draft.areas, ...map.areas].find((entry) => entry.id === item.area)
    if (!area || !isSuperseded(map, rule, item.area))
      return wasDecided(map, rule.id) ? distrust(map, item) : item
    return doubtCase(area, rule, {
      kind: `superseded:${item.kind}`,
      title: `Voltou a valer? ${item.title}`,
      missing: 'Você já tinha trocado ou retirado esta regra, mas a fonte voltou a trazer o texto.',
      next: 'Confirme com quem cuida do produto qual regra vale e corrija a documentação.',
    })
  })
}

function clearPending({ map }: Work, rule: Rule) {
  map.decisions = map.decisions.filter(
    (entry) => entry.rule !== rule.id || entry.status !== 'pending',
  )
}

/** Without a confirmed expectation there is nothing to protect, so the new reading is enough. */
function renew(work: Work, rule: Rule, { twin, cases }: Match) {
  const { map, matches, answered } = work
  const free = matches.left.filter((found) => found.owner === rule.id)
  matches.left = matches.left.filter((found) => found.owner !== rule.id)
  const own = [...cases, ...free.flatMap((found) => found.cases)]
  const placed = own.some(isDefined)
  const kept = casesOf(map.cases, rule.id).filter(
    // The screen that an agent suggested is not needed when the document already says it.
    (item) => item.origin !== 'derived' && !(placed && item.kind === 'place'),
  )
  const ids = new Set(kept.map((item) => item.id))
  const next = { ...rule, line: twin.line, section: twin.section }
  const adopted = own.map((item) => adopt(map, item, rule.id))
  const fresh = guarded(work, next, adopted)
  work.rules.push(next)
  work.cases.push(...kept, ...fresh.filter(({ id }) => !ids.has(id) && !answered.has(id)))
}

/** The rule is the same. Its confirmed cases stay, and the reading only adds what is missing. */
function keep(work: Work, rule: Rule, before: readonly Case[], { twin, cases }: Match) {
  const { map } = work
  work.rules.push({ ...rule, line: twin.line, section: twin.section })
  const fresh = cases
    .filter((item) => item.kind !== 'place')
    .map((item) => adopt(map, item, rule.id))
  const slots = new Set(fresh.map(slotOf))
  // With no case in the reading, the document only stopped saying the screen.
  const kept = before.filter(
    (item) => isDefined(item) || item.origin !== 'derived' || !fresh.length || slots.has(item.kind),
  )
  // A case written by an agent already covers the sentence in its screen.
  const known = new Set(
    kept.flatMap((item) =>
      item.origin === 'agent' && isDefined(item)
        ? [slotOf(item), `rule:${item.area}`]
        : [slotOf(item)],
    ),
  )
  work.cases.push(
    ...kept,
    ...fresh
      .filter((item) => !known.has(slotOf(item)) && !work.answered.has(item.id))
      // A case that the person let go can come back, but not with its old tests.
      .map((item) => (isDefined(item) && wasDecided(map, rule.id) ? distrust(map, item) : item)),
  )
}

/** Keep the confirmed rule and ask the person about what the source says now. */
function raise(work: Work, rule: Rule, before: readonly Case[], next: Found | undefined) {
  const { map, now, draft } = work
  const key = proposalKey(rule, next)
  const cases = next?.cases ?? []
  const line = next?.rule.line ?? 0
  work.rules.push(rule)
  work.cases.push(...before)
  const known = map.decisions.find((entry) => entry.key === key && entry.status !== 'accepted')
  if (known?.status === 'pending') {
    // The proposal is the same, but its cases and its line can be others now.
    map.decisions = map.decisions.map((entry) =>
      entry === known ? { ...entry, cases, line } : entry,
    )
    return
  }
  clearPending(work, rule)
  if (known) return
  const decision: Decision = {
    id: idOf('d', key, now),
    key,
    rule: rule.id,
    kind: next ? 'changed' : 'removed',
    current: rule.text,
    proposal: next?.rule.text ?? '',
    file: rule.file,
    line,
    cases,
    finding: reasonOf(map, draft, rule, next),
    status: 'pending',
    created: now,
  }
  map.decisions.unshift(decision)
  work.decisions.push(decision.id)
}

/** Some screens left the sentence and others did not. The ones that left are decided apart. */
function divide(work: Work, rule: Rule, before: readonly Case[], match: Match) {
  const next = work.matches.next.get(rule.id)
  const lost = new Set(match.lost)
  // The sentence is confirmed now, so only its new reading says which questions are left.
  const others = before.filter(
    (item) => !lost.has(item) && (isDefined(item) || item.origin !== 'derived'),
  )
  // A new screen of the same sentence also needs the rule, so it cannot wait with the lost ones.
  const stays = others.some(isDefined) || work.matches.left.some(({ owner }) => owner === rule.id)
  if (!stays) return raise(work, rule, before, next)
  clearPending(work, rule)
  keep(work, rule, others, match)
  // The same screen can leave more than once, and the rule of the first time can still be here.
  const name = idOf('r', rule.id, ...match.lost.map((item) => item.id))
  const id = freeName([...work.map.rules, ...work.rules], name, rule.text)
  const cases = match.lost.map((item) => ({ ...item, rule: id }))
  raise(work, { ...rule, id }, cases, next)
}

function retain(work: Work, rule: Rule, before: Case[]) {
  work.rules.push(rule)
  work.cases.push(...before)
  // The source went back to the confirmed text, so there is nothing left to decide.
  if (!work.draft.unread.includes(rule.file)) clearPending(work, rule)
}

function settle(work: Work, rule: Rule) {
  const { map, held, matches } = work
  const before = casesOf(map.cases, rule.id)
  if (held(rule)) return retain(work, rule, before)
  const match = matches.known.get(rule.id)
  const confirmed = before.some(isDefined)
  if (!match) {
    if (confirmed) raise(work, rule, before, matches.next.get(rule.id))
    return
  }
  const { twin, cases, lost } = match
  const same = twin.text === rule.text
  if (!confirmed) {
    if (same) renew(work, rule, match)
    // Another text is another rule, even when the source gives it the same name.
    else matches.left.push({ rule: twin, cases, owner: undefined })
    return
  }
  const doubtful = !cases.some(isDefined) && cases.some((item) => item.kind !== 'place')
  const gone = withdrawn(rule, before, cases).length > 0
  if (!same || gone || (doubtful && !lost.length))
    return raise(work, rule, before, { rule: twin, cases })
  if (lost.length) return divide(work, rule, before, match)
  clearPending(work, rule)
  keep(work, rule, before, match)
}

/** A name that is already used belongs to another text now, and so can the next one. */
function freeName(rules: readonly Rule[], id: string, text: string): string {
  const used = rules.some((item) => item.id === id)
  return used ? freeName(rules, idOf('r', id, text), text) : id
}

/** Rules that the map did not have. */
function enter(work: Work) {
  const { map, matches, rules, answered } = work
  for (const { rule, cases, owner } of matches.left) {
    const id = owner ?? freeName(rules, rule.id, rule.text)
    const next = { ...rule, id }
    if (!owner) rules.push(next)
    const adopted = cases.map((item) => adopt(map, item, id))
    const ids = new Set(work.cases.map((item) => item.id))
    const same = map.rules.some((item) => item.id === id && item.text === rule.text)
    work.cases.push(
      ...guarded(work, next, adopted).filter(
        (item) => !ids.has(item.id) && !(same && answered.has(item.id)),
      ),
    )
  }
}

function mergeAreas({ map, draft, cases }: Work) {
  const found = new Set(draft.areas.map((area) => area.id))
  const used = new Set(cases.map((item) => item.area))
  const lost = map.areas
    .filter((area) => !found.has(area.id) && used.has(area.id))
    .map((area) =>
      area.id === unplacedArea.id || draft.unread.includes(area.file)
        ? area
        : { ...area, gone: true },
    )
  const areas = draft.areas.filter((area) => area.id !== unplacedArea.id || used.has(area.id))
  return [...areas, ...lost]
}

/** Lists of the person only keep cases that still exist. A request is a record and never changes. */
function cleanLists(map: CoverageMap) {
  const ids = new Set(map.cases.map((item) => item.id))
  const has = (id: string) => ids.has(id)
  map.plan = map.plan.filter(has)
  map.later = map.later.filter(has)
  map.asked = map.asked.filter(has)
  map.links = map.links.filter((link) => has(link.case))
  const areas = new Set(map.areas.map((area) => area.id))
  map.photos = Object.fromEntries(Object.entries(map.photos).filter(([id]) => areas.has(id)))
}

/**
 * Questions about an area, without a rule. The ones of an agent stay, and so do the ones of a
 * source that could not be read now.
 */
function looseQuestions({ map, draft, answered }: Work) {
  const fresh = draft.cases.filter(
    (item) => !item.rule && item.kind !== 'no-rule' && !answered.has(item.id),
  )
  const ids = new Set(fresh.map((item) => item.id))
  const kept = map.cases.filter((item) => {
    if (item.rule || item.kind === 'no-rule' || ids.has(item.id)) return false
    const area = map.areas.find((entry) => entry.id === item.area)
    return item.origin === 'agent' || (!!area && draft.unread.includes(area.file))
  })
  return [...fresh, ...kept]
}

function startWork(map: CoverageMap, draft: Draft, holds: Holds, now: string): Work {
  const nameOf = (rule: Rule) => `${rule.file}\n${rule.text}`
  const texts = new Set(draft.rules.map(nameOf))
  // The reading only takes sentences that look like a rule. An agent can quote the others.
  const quoted = (rule: Rule) =>
    !texts.has(nameOf(rule)) &&
    casesOf(map.cases, rule.id).some((item) => item.origin === 'agent') &&
    holds(rule.file, rule.text)
  const held = (rule: Rule) =>
    rule.origin === 'person' || draft.unread.includes(rule.file) || quoted(rule)
  const answers = map.rules.flatMap((rule) =>
    rule.origin === 'person' && rule.key ? [rule.key] : [],
  )
  return {
    ...{ map, draft, now, held, matches: matchRules(map, draft, held) },
    answered: new Set(answers),
    ...{ rules: [], cases: [], decisions: [] },
  }
}

/** Apply a new reading to the map. */
export function mergeDraft(map: CoverageMap, draft: Draft, holds: Holds, now: string): MergeResult {
  const before = new Set(map.cases.map((item) => item.id))
  const work = startWork(map, draft, holds, now)
  for (const rule of map.rules) settle(work, rule)
  enter(work)
  work.cases.push(...looseQuestions(work))
  map.areas = mergeAreas(work)
  map.rules = work.rules
  map.cases = [...work.cases, ...silentAreas(map.areas, work.cases)]
  const unread = Object.entries(map.files).filter(([key]) => draft.unread.includes(key))
  map.files = { ...draft.files, ...Object.fromEntries(unread) }
  map.gaps = draft.gaps
  map.read = now
  const rules = new Set(map.rules.map((rule) => rule.id))
  map.decisions = map.decisions.filter(
    (entry) => entry.status !== 'pending' || rules.has(entry.rule),
  )
  cleanLists(map)
  const after = new Set(map.cases.map((item) => item.id))
  return {
    added: [...after].filter((id) => !before.has(id)).length,
    removed: [...before].filter((id) => !after.has(id)).length,
    decisions: work.decisions,
  }
}

/** The person kept the confirmed expectation. The same proposal is not raised again. */
export function keepRule(map: CoverageMap, decision: Decision, now: string) {
  map.decisions = map.decisions.map((entry) =>
    entry.id === decision.id ? { ...entry, status: 'kept', decided: now } : entry,
  )
}

/** The new sentence did not say its screen. A single confirmed case stays where it was. */
function relocated(map: CoverageMap, old: Case, rule: Rule, item: Case): Case | undefined {
  const area = map.areas.find((entry) => entry.id === old.area)
  if (item.kind !== 'place' || !isSentence(old) || !area?.path || area.gone) return undefined
  // Steps and values of the old sentence would check the old rule, so all of them are new.
  return { ...definedCase(area, rule, rule, `rule:${area.id}`), id: old.id }
}

/** A case that an agent wrote for the old sentence waits for a person. It is not thrown away. */
function toReview(area: Area, rule: Rule, old: Case): Case {
  const question = doubtCase(area, rule, {
    kind: `review:${old.id}`,
    title: `Rever: ${old.title}`,
    missing: 'Este caso foi sugerido para a regra anterior. Ninguém conferiu se ele ainda vale.',
    next: 'Compare o caso com a regra nova e confirme o resultado esperado.',
  })
  return { ...question, origin: 'agent' }
}

type TestsOf = (id: string) => string[]

/**
 * Put a new case in the name of the confirmed one. Its old tests lose credit, except when the case
 * of a contract still sends and expects the same.
 */
function renamed(map: CoverageMap, { item, rule: next }: Stated, old: Case, testsOf: TestsOf) {
  const before = map.rules.find((entry) => entry.id === old.rule)
  if (
    next?.origin === 'contract' &&
    isEquivalent({ item: old, rule: before }, { item, rule: next })
  )
    return { ...item, id: old.id, ...(old.outdated && { outdated: old.outdated }) }
  const digests = new Map(map.tests.map((test) => [test.file, test.digest]))
  const files = testsOf(old.id).flatMap((file) => {
    const digest = digests.get(file) ?? map.files[file]?.digest
    return digest ? [[file, digest] as const] : []
  })
  const { id, rule, outdated } = old
  return distrust(map, { ...item, id, ...(rule && { rule }), ...(outdated && { outdated }) }, files)
}

/** Cases of the accepted text. Only a confirmed case can give its name to another one. */
function acceptedCases(map: CoverageMap, decision: Decision, rule: Rule, testsOf: TestsOf) {
  const confirmed = casesOf(map.cases, rule.id).filter(isDefined)
  const [first] = confirmed
  const only = decision.cases.length === 1 && confirmed.length === 1 ? first : undefined
  const used = new Set<string>()
  const next = decision.cases.map((item): Case => {
    const placed = only && !isDefined(item) ? relocated(map, only, rule, item) : undefined
    const wanted = placed ?? item
    // A question has no result, whatever the old case or the proposal says.
    if (!isDefined(wanted)) return { ...adopt(map, item, rule.id), expected: '', input: '' }
    const moved = only && isSentence(only) && isSentence(wanted) ? only : undefined
    const old = confirmed.find((entry) => slotOf(entry) === slotOf(wanted)) ?? moved
    if (!old) return distrust(map, adopt(map, wanted, rule.id))
    used.add(old.id)
    return renamed(map, { item: wanted, rule }, old, testsOf)
  })
  const review = confirmed.flatMap((old) => {
    const area = map.areas.find((entry) => entry.id === old.area)
    return old.origin === 'agent' && !used.has(old.id) && area ? [toReview(area, rule, old)] : []
  })
  return [...next, ...review]
}

/** Every accepted case needs an area in the map. The proposal can bring one that is not there. */
function housed(map: CoverageMap, rule: Rule, cases: readonly Case[]): Case[] {
  const known = new Set([...map.areas.map((area) => area.id), unplacedArea.id])
  const list = cases.map((item) =>
    known.has(item.area)
      ? item
      : doubtCase(unplacedArea, rule, {
          kind: 'place',
          title: item.title,
          missing: 'A tela ou operação desta regra não está mais no mapa.',
          next: 'Diga na documentação em qual tela a regra vale e atualize o mapa.',
        }),
  )
  const unplaced = list.some((item) => item.area === unplacedArea.id)
  if (unplaced && !map.areas.some((area) => area.id === unplacedArea.id))
    map.areas = [...map.areas, unplacedArea]
  return [...new Map(list.map((item) => [item.id, item])).values()]
}

/**
 * The person accepted what the source says now. Tests that checked the old rule lose credit until
 * their files change, because nothing shows yet that they check the new one.
 */
export function acceptRule(
  map: CoverageMap,
  decision: Decision,
  now: string,
  testsOf: (id: string) => string[],
) {
  const old = map.rules.find((rule) => rule.id === decision.rule)
  const others = map.cases.filter((item) => item.rule !== decision.rule)
  // The decision also remembers where the old rule was valid, in case the text comes back.
  const cases = [...decision.cases, ...casesOf(map.cases, decision.rule).filter(isDefined)]
  if (old && decision.proposal) {
    const rule = { ...old, text: decision.proposal, line: decision.line }
    const accepted = acceptedCases(map, decision, rule, testsOf)
    map.cases = [...others, ...housed(map, rule, accepted)]
    map.rules = map.rules.map((item) => (item === old ? rule : item))
  } else {
    map.cases = others
    map.rules = map.rules.filter((rule) => rule.id !== decision.rule)
  }
  map.cases.push(...silentAreas(map.areas, map.cases))
  map.decisions = map.decisions.map((entry) =>
    entry.id === decision.id ? { ...entry, cases, status: 'accepted', decided: now } : entry,
  )
  cleanLists(map)
}
