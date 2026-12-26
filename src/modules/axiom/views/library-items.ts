/** What the library shows, grouped by module of the product. Nothing here is invented or merged. */
import { href, type LucideName, mark } from '../design/components.js'
import { plural } from '../format.js'
import type { KnowledgeModel, Rule, Source } from '../knowledge-rules.js'
import type { MissionReads, Rule as DeskRule, TicketSpec } from '../missions/model.js'
import { reviewDate } from './knowledge-parts.js'

export type Shelf = 'documents' | 'rules' | 'tickets' | 'code'
export interface LibraryItem {
  id: string
  module: string
  shelf: Shelf
  title: string
  detail: string
  /** Text of the source, shown inline without leaving the page. */
  text: string
  markHtml: string
  href: string
}

export const shelves: readonly (readonly [Shelf, string, LucideName])[] = [
  ['documents', 'Documentos', 'file-text'],
  ['rules', 'Regras', 'scroll-text'],
  ['tickets', 'Chamados', 'message-square-text'],
  ['code', 'Código e testes', 'code-xml'],
]
export const noModule = 'Sem módulo'

/** Each state is a word and an icon. Only an approved rule is an expected result. */
export const ruleMarks = {
  approved: () => mark('pass', 'circle-check', 'Aprovada'),
  hypothesis: () => mark('run', 'circle-help', 'Hipótese'),
  divergence: () => mark('warn', 'triangle-alert', 'Divergência'),
  divergent: () => mark('warn', 'triangle-alert', 'Divergência'),
}

const ruleItem = (rule: Rule): LibraryItem => ({
  id: rule.id,
  module: rule.area ?? noModule,
  shelf: 'rules',
  title: rule.title,
  detail: `${rule.id} · ${rule.reviewed ? `Revisada em ${reviewDate(rule.reviewed)}` : 'Sem revisão'}`,
  text: (rule.approved ?? rule.hypothesis ?? rule.observed[0])?.text ?? 'Sem texto registrado.',
  markHtml: ruleMarks[rule.state](),
  href: href('rule', { id: rule.id }),
})

function shelfOf({ kind }: Source): Shelf {
  if (kind.startsWith('Chamados')) return 'tickets'
  return /^(?:Código|Commits|Testes)/.test(kind) ? 'code' : 'documents'
}

/** A source belongs to every module whose rules rely on it. */
function sourceItems(source: Source, rules: Rule[]): LibraryItem[] {
  const linked = rules.filter((rule) => rule.sources.includes(source.id))
  const modules = new Set(linked.map((rule) => rule.area ?? noModule))
  if (!modules.size) modules.add(noModule)
  return [...modules].map((module) => ({
    id: source.id,
    module,
    shelf: shelfOf(source),
    title: source.name,
    detail: [source.kind, source.detail].filter(Boolean).join(' · '),
    text: linked.length
      ? `Sustenta ${plural(linked.length, 'regra', 'regras')}: ${linked.map((rule) => rule.title).join('; ')}.`
      : 'Nenhuma regra desta base usa esta fonte.',
    markHtml: source.read
      ? mark('pass', 'circle-check', source.reading)
      : mark('warn', 'triangle-alert', source.reading),
    href: href('document', { id: source.id }),
  }))
}

/** Rules and sources of the knowledge base of a product. */
export const modelItems = ({ rules, sources }: KnowledgeModel): LibraryItem[] => [
  ...sources.flatMap((source) => sourceItems(source, rules)),
  ...rules.map(ruleItem),
]

export interface DeskEntry {
  rule: DeskRule
  tickets: TicketSpec[]
}
/** Every rule of the synthetic catalog once, with the tickets that consult it. */
export function deskRules({ catalog }: MissionReads): DeskEntry[] {
  const found = new Map<string, DeskEntry>()
  for (const ticket of catalog.tickets)
    for (const rule of catalog.rules(ticket.number)) {
      const entry = found.get(rule.id) ?? { rule, tickets: [] }
      entry.tickets.push(ticket)
      found.set(rule.id, entry)
    }
  return [...found.values()]
}

const areasOf = ({ tickets }: DeskEntry) => [...new Set(tickets.map((ticket) => ticket.area))]

const deskRuleItems = (entry: DeskEntry): LibraryItem[] =>
  areasOf(entry).map((module) => ({
    id: entry.rule.id,
    module,
    shelf: 'rules',
    title: entry.rule.title,
    detail: `${entry.rule.id} · ${entry.rule.source}`,
    text: entry.rule.text,
    markHtml: ruleMarks[entry.rule.state](),
    href: href('rule', { id: entry.rule.id }),
  }))

function deskDocuments(entries: DeskEntry[]): LibraryItem[] {
  const names = new Set(entries.map((entry) => entry.rule.source))
  return [...names].flatMap((name) => {
    const own = entries.filter((entry) => entry.rule.source === name)
    return [...new Set(own.flatMap(areasOf))].map((module): LibraryItem => {
      const rules = own.filter((entry) => areasOf(entry).includes(module))
      return {
        id: name,
        module,
        shelf: 'documents',
        title: name,
        detail: `Documento fictício · ${plural(rules.length, 'regra', 'regras')}`,
        text: rules.map(({ rule }) => `${rule.id} · ${rule.text}`).join('\n'),
        markHtml: '',
        href: href('document', { id: name }),
      }
    })
  })
}

/** Commits of the versions under test and of the one that brings the correction. */
function deskCommits({ catalog }: MissionReads): LibraryItem[] {
  const versions = new Set([
    ...catalog.tickets.map((ticket) => ticket.version),
    catalog.fixedVersion,
  ])
  return [...versions].flatMap((version) =>
    catalog.manifest(version).commits.map((commit) => ({
      id: commit.sha,
      module: 'Versões',
      shelf: 'code' as const,
      title: commit.summary,
      detail: `${commit.sha} · ${commit.repository} · versão ${version}`,
      text: `Módulo ${commit.module}. ${commit.summary}`,
      markHtml: '',
      href: href('document', { id: commit.sha }),
    })),
  )
}

/** The synthetic catalog, and only the tickets that this laboratory already received. */
export function deskItems(desk: MissionReads): LibraryItem[] {
  const entries = deskRules(desk)
  const seen = new Set<string>()
  const received = desk.tickets().filter(({ spec }) => {
    const repeated = seen.has(spec.number)
    seen.add(spec.number)
    return !repeated
  })
  return [
    ...deskDocuments(entries),
    ...entries.flatMap(deskRuleItems),
    ...received.map(({ id, spec }): LibraryItem => ({
      id: spec.number,
      module: spec.area,
      shelf: 'tickets',
      title: spec.title,
      detail: `Chamado #${spec.number} · versão ${spec.version}`,
      text: spec.description,
      markHtml: '',
      href: href('ticket', { id }),
    })),
    ...deskCommits(desk),
  ]
}

/** Text without accents or capitals, for searches. */
export const fold = (text: string) =>
  text
    .normalize('NFD')
    .replaceAll(/\p{Mn}/gu, '')
    .toLowerCase()

/** Search over what is on the shelves. An item of two modules appears once. */
export function search(items: LibraryItem[], words: string) {
  const seen = new Set<string>()
  return items.filter((item) => {
    const key = `${item.shelf} ${item.id}`
    const text = fold([item.id, item.title, item.detail, item.text, item.module].join('\n'))
    if (seen.has(key) || !text.includes(fold(words))) return false
    seen.add(key)
    return true
  })
}
