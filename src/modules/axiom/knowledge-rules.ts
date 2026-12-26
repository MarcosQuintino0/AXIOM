/** Pure projection of one authorized knowledge view into what the panel shows. */
import { hiddenBlockOf, refutationsOf, supportedReview } from '../../context/knowledge/authority.js'
import type { KnowledgeRecord, KnowledgeView } from '../../context/knowledge/index.js'
import { redact } from '../../context/safety.js'
import type { IconName, Tone } from './design/components.js'

export type RuleState = 'divergence' | 'hypothesis' | 'approved'

export interface Statement {
  text: string
  /** File name and line of the citation, never a full path. */
  origin: string
}

interface Observation extends Statement {
  stale: boolean
}

export interface Rule {
  id: string
  title: string
  state: RuleState
  stale: boolean
  /** The authority of the rule is challenged by something that cannot be cited. */
  blocked: boolean
  /** Expected behaviour. Present only while the approval stands. */
  approved?: Statement
  /** Text of a rule that is not an expected result. Exclusive with `approved`. */
  hypothesis?: Statement & { fromAi?: boolean }
  /** What was seen. It never becomes the expected behaviour. */
  observed: Observation[]
  /** Why the rule is disputed, in the words shown to the person. */
  contests: string[]
  version: string
  /** Day or instant of the latest review that judges this rule. */
  reviewed?: string
  sources: string[]
  area?: string
  repository?: string
  /** The data itself states that what was observed agrees with the rule. */
  matched?: boolean
}

export interface Source {
  id: string
  name: string
  detail: string
  kind: string
  icon: IconName
  tone: Tone
  read: boolean
  /** "Lida", or why the source was not fully read. */
  reading: string
}

export interface KnowledgeModel {
  rules: Rule[]
  sources: Source[]
  version: string
  asOf: string
  revision: number
  /** Synthetic data of the demonstration. */
  sample: boolean
}

const order: Record<RuleState, number> = { divergence: 0, hypothesis: 1, approved: 2 }

/** What needs a decision comes first, then the most recently reviewed. */
export const sortRules = (rules: Rule[]) =>
  rules.toSorted(
    (a, b) =>
      order[a.state] - order[b.state] ||
      (b.reviewed ?? '').localeCompare(a.reviewed ?? '') ||
      a.id.localeCompare(b.id),
  )

const maxTitle = 80

function shorten(text: string) {
  if (text.length <= maxTitle) return text
  const cut = text.slice(0, maxTitle + 1)
  const space = cut.lastIndexOf(' ')
  return cut.slice(0, space > 0 ? space : maxTitle).trimEnd()
}

/** First short sentence of a text, without markup marks or an ellipsis. */
export function titleOf(text: string) {
  const line =
    text
      .trim()
      .split(/\r?\n/)
      .map((s) => s.replace(/^[#>*\-\s]+/, '').trim())
      .find(Boolean) ?? ''
  const sentence = /^.*?(?=[.!?](?:\s|$)|$)/.exec(line)?.[0]
  return shorten(sentence || line)
}

const fileName = (record: KnowledgeRecord) =>
  redact(record.origin.split(/[\\/]/).findLast((part) => part !== '') ?? record.source)

const statement = (record: KnowledgeRecord): Statement => ({
  text: redact(record.text),
  origin: `${fileName(record)} · linha ${record.line}`,
})

function indexView(view: KnowledgeView) {
  return {
    view,
    records: new Map(view.items.map((item) => [item.id, item])),
    refutations: refutationsOf(view),
    hidden: hiddenBlockOf(view),
    decisions: view.items.filter((item) => item.kind === 'decision'),
  }
}

type Index = ReturnType<typeof indexView>

/** Current reviews that judge this exact version of the rule. */
function reviewsOf({ records, decisions }: Index, rule: KnowledgeRecord) {
  return decisions.flatMap((item) => {
    const review = supportedReview(records, item, rule)
    return review ? [{ item, review }] : []
  })
}

type Reviews = ReturnType<typeof reviewsOf>

const unblocked = ({ hidden, refutations }: Index, record: KnowledgeRecord) =>
  !hidden(record) && !refutations(record).direct.length

/** As in the status of a claim, a challenged rule of the same key blocks its siblings. */
function blockedKey(index: Index, rule: KnowledgeRecord) {
  const key = rule.claim?.key
  if (key === undefined) return false
  return index.view.items.some(
    (item) =>
      item.kind === 'rule' && !item.stale && item.claim?.key === key && !unblocked(index, item),
  )
}

const isObservation = (record: KnowledgeRecord | undefined) =>
  record?.kind === 'evidence' || record?.kind === 'test'

/** A different observed value disputes a rule without replacing its approval. */
function onlyObserved(index: Index, rule: KnowledgeRecord, conflicts: KnowledgeView['conflicts']) {
  return conflicts.every(({ key, ids }) =>
    ids.every((id) => {
      const other = index.records.get(id)
      const agrees = key === rule.claim?.key && other?.claim?.value === rule.claim.value
      return agrees || isObservation(other)
    }),
  )
}

/** The first confirmation that nothing challenges, and whether something blocks the authority. */
function confirmationOf(index: Index, rule: KnowledgeRecord, reviews: Reviews) {
  const confirmations = reviews.filter(({ review }) => review.verdict === 'confirmed')
  const confirmation = confirmations.find(({ item }) => unblocked(index, item))
  const overruled = confirmations.length > 0 && !confirmation
  const blocked = index.hidden(rule) || blockedKey(index, rule) || overruled
  return { confirmation, blocked }
}

/** Claim conflicts that involve the rule or a ground of its confirmation. */
function conflictsOf({ view }: Index, rule: KnowledgeRecord, grounds: { id: string }[]) {
  const involved = new Set([rule.id, ...grounds.map(({ id }) => id)])
  return view.conflicts.filter(({ ids }) => ids.some((id) => involved.has(id)))
}

function stateOf(disputed: boolean, standing: boolean): RuleState {
  if (disputed) return 'divergence'
  return standing ? 'approved' : 'hypothesis'
}

/** Apply the authority functions to one rule. */
function judge(index: Index, rule: KnowledgeRecord, reviews: Reviews) {
  const direct = index.refutations(rule).direct
  const { confirmation, blocked } = confirmationOf(index, rule, reviews)
  const grounds = confirmation ? [confirmation.item, ...confirmation.review.references] : []
  const conflicts = conflictsOf(index, rule, grounds)
  const unchallenged = !direct.length && !blocked && onlyObserved(index, rule, conflicts)
  const standing = !rule.stale && confirmation !== undefined && unchallenged
  const state = stateOf(direct.length > 0 || conflicts.length > 0, standing)
  return { direct, conflicts, blocked, standing, state }
}

function contestsOf(index: Index, reviews: Reviews, found: ReturnType<typeof judge>) {
  const refuted = found.direct.map((id) => {
    const own = reviews.find(({ item }) => item.id === id)
    return own ? redact(own.review.reason) : 'Uma regra ou evidência de origem foi refutada.'
  })
  const rival = found.conflicts.map(({ ids }) => {
    const sources = new Set(ids.map((id) => index.records.get(id)?.source ?? id))
    return `Há valores diferentes para o mesmo ponto nas fontes: ${[...sources].join(', ')}.`
  })
  return [...new Set([...refuted, ...rival])]
}

/** An independent observation can share the claim without deriving from the rule. */
function relatedRecords(index: Index, rule: KnowledgeRecord) {
  const key = rule.claim?.key
  return index.view.items.filter(
    (item) =>
      item.derivedFrom?.includes(rule.id) ||
      (key !== undefined && isObservation(item) && item.claim?.key === key),
  )
}

/** Records in scope that describe, support or dispute the rule. */
function linkedTo(index: Index, rule: KnowledgeRecord, reviews: Reviews) {
  const ids = new Set([
    ...(rule.derivedFrom ?? []),
    ...relatedRecords(index, rule).map(({ id }) => id),
    ...reviews.flatMap(({ review }) => review.references.map(({ id }) => id)),
  ])
  ids.delete(rule.id)
  return [...ids].flatMap((id) => index.records.get(id) ?? [])
}

function ruleOf(index: Index, record: KnowledgeRecord): Rule {
  const reviews = reviewsOf(index, record)
  const found = judge(index, record, reviews)
  const linked = linkedTo(index, record, reviews)
  const observed = linked.filter(isObservation)
  const rivals = found.conflicts.flatMap(({ ids }) =>
    ids.flatMap((id) => index.records.get(id) ?? []),
  )
  const related = [record, ...linked, ...rivals, ...reviews.map(({ item }) => item)]
  const [reviewed] = reviews
    .map(({ review }) => review.reviewedOn)
    .toSorted()
    .reverse()
  return {
    id: record.id,
    title: titleOf(redact(record.text)) || record.id,
    state: found.state,
    stale: record.stale,
    blocked: found.blocked,
    ...(found.standing ? { approved: statement(record) } : { hypothesis: statement(record) }),
    observed: observed.map((item) => ({ ...statement(item), stale: item.stale })),
    contests: contestsOf(index, reviews, found),
    version: redact(record.version),
    ...(reviewed && { reviewed }),
    sources: [...new Set(related.map((item) => item.source))],
  }
}

const gapWords: Record<KnowledgeView['gaps'][number]['reason'], string> = {
  missing: 'Ausente',
  removed: 'Removida',
  revoked: 'Revogada',
  unavailable: 'Indisponível',
  'outside-validity': 'Fora da validade',
  dependency: 'Dependência ausente',
}

interface KindLook {
  label: string
  icon: IconName
  tone: Tone
}

const look = (label: string, icon: IconName, tone: Tone): KindLook => ({ label, icon, tone })

const kindLooks: Record<KnowledgeRecord['kind'], KindLook> = {
  document: look('Documentação', 'doc', 'pass'),
  release: look('Versão publicada', 'doc', 'pass'),
  evidence: look('Evidências', 'term', 'run'),
  code: look('Código', 'api', 'run'),
  ticket: look('Chamados', 'list', 'run'),
  commit: look('Commits', 'branch', 'run'),
  test: look('Testes', 'term', 'run'),
  rule: look('Regras', 'shield', 'pass'),
  decision: look('Revisões', 'check', 'pass'),
}

const emptyLook = look('Sem registros', 'layers', 'idle')
const listed = (words: string[]) => new Intl.ListFormat('pt-BR').format(words)

function detailOf(items: KnowledgeRecord[]) {
  const files = [...new Set(items.map(fileName))]
  if (!files.length) return 'Nenhum registro disponível'
  const rest = files.length - 2
  return files.slice(0, 2).join(', ') + (rest > 0 ? ` e mais ${rest}` : '')
}

function sourceOf(view: KnowledgeView, id: string): Source {
  const items = view.items.filter((item) => item.source === id)
  const looks = [...new Set(items.map((item) => item.kind))].map((kind) => kindLooks[kind])
  const [first = emptyLook] = looks
  const gap = view.gaps.find((entry) => entry.source === id)
  return {
    id,
    name: redact(id),
    detail: detailOf(items),
    kind: looks.length ? listed(looks.map(({ label }) => label)) : first.label,
    icon: first.icon,
    tone: first.tone,
    read: !gap,
    reading: gap ? gapWords[gap.reason] : 'Lida',
  }
}

/** Build the screen model from an authorized view and the sources its scope grants. */
export function projectKnowledge(view: KnowledgeView, granted: readonly string[]): KnowledgeModel {
  const index = indexView(view)
  const rules = view.items.filter((item) => item.kind === 'rule')
  const sources = new Set([...granted, ...view.gaps.map((gap) => gap.source)])
  return {
    rules: sortRules(rules.map((item) => ruleOf(index, item))),
    sources: [...sources].map((id) => sourceOf(view, id)),
    version: redact(view.version),
    asOf: view.asOf,
    revision: view.revision,
    sample: false,
  }
}
