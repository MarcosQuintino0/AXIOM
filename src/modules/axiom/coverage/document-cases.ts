/** Cases and questions of the documents, each one in the screen or operation of its rule. */
import type { Derived } from './contract-cases.js'
import { placesOf } from './document-place.js'
import { doubtAbout } from './document-rules.js'
import type { Statement } from './document-text.js'
import { type Area, type Case, fold, type Rule } from './model.js'
import {
  definedCase,
  type Doubt,
  doubtCase,
  readDocuments,
  ruleOf,
  unplacedArea,
} from './rule-cases.js'
import type { SourceFile } from './sources.js'
import { shorten } from './words.js'

/** The question about a rule whose screen the source does not say. */
export const unplaced = (text: string): Doubt => ({
  kind: 'place',
  title: `Onde conferir: ${shorten(text, 80)}`,
  missing: 'A regra existe, mas a documentação não diz em qual tela ela vale.',
  next: 'Diga na documentação qual tela aplica a regra, ou confirme a regra na tela certa.',
})

interface Entry {
  statement: Statement
  area: Area
  rule: Rule
  item: Case
}

/** Whether the headings alone tell the screen. A name inside the sentence is not enough. */
const isHeaded = (statement: Statement, areas: readonly Area[]) =>
  placesOf({ ...statement, about: '', book: '', title: '' }, areas).areas.length > 0

function entriesOf(statement: Statement, areas: readonly Area[]): Entry[] {
  const rule = ruleOf(statement)
  const { areas: found, cited } = placesOf(statement, areas)
  const names = cited.join(', ')
  const main = found[0] ?? unplacedArea
  const ask = (doubt: Doubt) => ({
    ...{ statement, area: main, rule },
    item: doubtCase(main, rule, doubt),
  })
  if (statement.doubt) return [ask(statement.doubt)]
  if (statement.declared && !isHeaded(statement, areas))
    return [ask(doubtAbout('declarative', statement.text))]
  if (!found.length) {
    const question = unplaced(statement.text)
    const missing = names ? `A regra cita ${names}, que não está no mapa.` : question.missing
    return [ask({ ...question, missing })]
  }
  // The area is part of the kind, so the same sentence can be checked in more than one screen.
  const entries = found.map((area) => ({
    ...{ statement, area, rule },
    item: definedCase(area, rule, statement, `rule:${area.id}`),
  }))
  if (!names) return entries
  const mention = ask({
    kind: 'mention',
    title: `A regra também vale para ${shorten(names, 70)}?`,
    missing: `A regra cita ${names}, mas o texto não diz se ela também vale ali.`,
    next: 'Confirme onde a regra vale e escreva isso na documentação.',
  })
  return [...entries, mention]
}

/** The sentence without its numbers, in its area and section. */
const frameOf = ({ area, statement: { section, text } }: Entry) =>
  [area.id, fold(section), fold(text).replaceAll(/\d+(?:[.,]\d+)*/g, '#')].join('\n')

/** Groups with the same sentence, one for each document, that do not have the same numbers. */
function disputesOf(entries: readonly Entry[]) {
  const frames = new Map<string, Entry[]>()
  for (const entry of entries) {
    if (entry.item.state !== 'defined') continue
    const frame = frameOf(entry)
    const group = frames.get(frame)
    if (group) group.push(entry)
    else frames.set(frame, [entry])
  }
  const disputes = [...frames.values()].filter((group) => {
    const files = new Set(group.map(({ rule }) => rule.file))
    const texts = new Set(group.map(({ rule }) => fold(rule.text)))
    // "Etapa 1" and "Etapa 2" in one document are a list, not a dispute.
    return texts.size > 1 && files.size === group.length
  })
  return new Map(disputes.flatMap((group) => group.map((entry) => [entry, group] as const)))
}

/** Two documents with the same sentence and other numbers cannot both be right. */
function disputed(entries: readonly Entry[]): Entry[] {
  const disputes = disputesOf(entries)
  return entries.map((entry) => {
    const group = disputes.get(entry)
    if (!group) return entry
    const others = group
      .filter(({ rule }) => rule.file !== entry.rule.file)
      .map(({ rule }) => `${rule.title}, linha ${rule.line}: “${rule.text}”`)
    const item = doubtCase(entry.area, entry.rule, {
      kind: 'conflict',
      title: `Qual valor vale? ${shorten(entry.rule.text, 80)}`,
      missing: `Outro documento traz a mesma regra com outro valor. ${others.join(' ')}`,
      next: 'Confirme o valor certo com quem cuida do produto e corrija o outro documento.',
    })
    return { ...entry, item }
  })
}

function unique<T extends { id: string }>(list: readonly T[]) {
  const seen = new Set<string>()
  return list.filter(({ id }) => !seen.has(id) && seen.add(id))
}

/** Read every document into rules and cases. What was left out is announced in `gaps`. */
export function documentCases(
  areas: readonly Area[],
  files: readonly SourceFile[],
): Derived & { gaps: string[] } {
  const { statements, gaps } = readDocuments(files)
  const entries = disputed(statements.flatMap((statement) => entriesOf(statement, areas)))
  return {
    rules: unique(entries.map(({ rule }) => rule)),
    cases: unique(entries.map(({ item }) => item)),
    gaps,
  }
}
