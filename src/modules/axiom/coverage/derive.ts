/** The map that the sources give by themselves, with no agent and no memory of earlier readings. */
import type { TicketEvidence } from '../../../context/evidence-types.js'
import { digest } from '../../../core/shared/hash.js'
import { strictJson } from '../../automation/json.js'
import type { Rule as KnownRule } from '../knowledge-rules.js'
import { findAreas } from './areas.js'
import { contractCases, type Derived } from './contract-cases.js'
import { documentCases, unplaced } from './document-cases.js'
import type { Area, Case, FileMark, Rule, SourceGroup } from './model.js'
import {
  definedCase,
  doubtCase,
  placeOf,
  ruleOf,
  type Statement,
  unplacedArea,
} from './rule-cases.js'
import { type FileKind, type Reading, type SourceFile, watchOf } from './sources.js'
import { shorten } from './words.js'

export { unplacedArea } from './rule-cases.js'

/** Everything that one reading may use. */
export interface Material extends Reading {
  knowledge: readonly KnownRule[]
  tickets: readonly TicketEvidence[]
}
export interface Draft {
  areas: Area[]
  rules: Rule[]
  cases: Case[]
  files: Record<string, FileMark>
  gaps: string[]
  unread: string[]
}

function knownStatement(rule: KnownRule): Statement {
  const source = rule.approved ?? rule.hypothesis ?? rule.observed[0]
  return {
    text: source?.text ?? rule.title,
    file: `biblioteca:${rule.id}`,
    title: source?.origin ?? 'Biblioteca',
    line: 0,
    section: rule.area ?? '',
    origin: 'knowledge',
    key: rule.id,
  }
}

const expired = (title: string) => ({
  kind: 'stale',
  title: `Ainda vale? ${shorten(title, 90)}`,
  missing: 'A aprovação desta regra venceu ou foi contestada na Biblioteca.',
  next: 'Revise a regra na Biblioteca antes de usar o texto como resultado esperado.',
})

/** An approved rule defines a case. A hypothesis or a divergence is only a question. */
function knowledgeCases(areas: readonly Area[], known: readonly KnownRule[]): Derived {
  const list = known.map((entry) => {
    const statement = knownStatement(entry)
    const rule = ruleOf(statement)
    const about = `${entry.title} ${statement.text}`
    const place = placeOf({ ...statement, section: entry.area ?? entry.title, about }, areas)
    const area = place ?? unplacedArea
    const observed = entry.observed.map(({ text }) => text).join(' ')
    if (entry.state === 'approved' && (entry.stale || entry.blocked))
      return { rule, item: doubtCase(area, rule, { ...expired(entry.title), observed }) }
    if (entry.state === 'approved' && entry.approved)
      return {
        rule,
        item: place
          ? { ...definedCase(area, rule, statement), observed: entry.matched ? '' : observed }
          : doubtCase(area, rule, unplaced(rule.text)),
      }
    const divergence = entry.state === 'divergence'
    const item = doubtCase(area, rule, {
      kind: 'unconfirmed',
      title: shorten(entry.title, 100),
      missing: divergence
        ? 'As fontes da Biblioteca não concordam sobre este comportamento.'
        : 'A Biblioteca guarda isto como hipótese. Ninguém aprovou a regra.',
      next: 'Revise a regra na Biblioteca ou confirme o resultado esperado com o produto.',
      observed,
    })
    return { rule, item }
  })
  return { rules: list.map(({ rule }) => rule), cases: list.map(({ item }) => item) }
}

/** A ticket says what was asked, not what this version does. It opens a question. */
function ticketCases(areas: readonly Area[], tickets: readonly TicketEvidence[]): Derived {
  const list = tickets.flatMap((ticket) =>
    // The text names the criterion. Its position would change when another one enters above it.
    [...new Set(ticket.acceptanceCriteria)].map((text, index) => {
      const statement: Statement = {
        text,
        file: `chamado:${ticket.id}`,
        title: `Chamado ${ticket.id}`,
        line: index + 1,
        section: ticket.title,
        origin: 'ticket',
      }
      const rule = ruleOf(statement)
      const area = placeOf(statement, areas) ?? unplacedArea
      const item = doubtCase(area, rule, {
        kind: 'asked',
        title: shorten(text, 100),
        missing: 'O chamado diz o que foi pedido. Falta confirmar se a regra vale nesta versão.',
        next: 'Confirme a regra com o produto e registre o resultado esperado aqui.',
      })
      return { rule, item }
    }),
  )
  return { rules: list.map(({ rule }) => rule), cases: list.map(({ item }) => item) }
}

/** An area found only in the code has no contract to calculate from. */
function undocumented(areas: readonly Area[], documented: ReadonlySet<string>): Case[] {
  return areas
    .filter((area) => area.layer === 'backend' && !documented.has(area.id))
    .map((area) =>
      doubtCase(area, undefined, {
        kind: 'no-contract',
        title: 'Qual é o contrato desta operação?',
        missing: 'A operação foi localizada no código, sem campos, limites e respostas descritos.',
        next: 'Inclua a operação no contrato OpenAPI em JSON e atualize o mapa.',
      }),
    )
}

/** Ask for the rule of each screen that has nothing to check. */
export function silentAreas(areas: readonly Area[], cases: readonly Case[]): Case[] {
  const used = new Set(cases.map((item) => item.area))
  return areas
    .filter((area) => !used.has(area.id) && area.path)
    .map((area) =>
      doubtCase(area, undefined, {
        kind: 'no-rule',
        title: `Qual é a regra para ${area.name}?`,
        missing: 'Nenhuma fonte selecionada diz qual resultado esperar aqui.',
        next: 'Inclua a documentação desta parte ou confirme uma regra com quem cuida do produto.',
      }),
    )
}

const groups: Partial<Record<FileKind, SourceGroup>> = {
  frontend: 'frontend',
  document: 'documents',
  contract: 'contract',
}

/** Whether the person let the map use this file. Tests are always read. */
function isPicked(file: SourceFile, picked: readonly SourceGroup[]) {
  if (file.kind === 'script') return picked.includes('frontend') || picked.includes('contract')
  const group = groups[file.kind]
  return !group || picked.includes(group)
}

/** Everything that can change the case of a rule of the knowledge base. */
const knownParts = ({ state, stale, blocked, approved, hypothesis, observed }: KnownRule) => [
  ...[state, stale, blocked, approved?.text, hypothesis?.text],
  observed.map(({ text }) => text),
]

function watchedFile(file: SourceFile, picked: readonly SourceGroup[]) {
  return file.kind !== 'package' && file.kind !== 'junit' && isPicked(file, picked)
}

/** Marks that tell later whether a source changed. Results and the version are read apart. */
export function marksOf({ files, knowledge, tickets }: Material, picked: readonly SourceGroup[]) {
  const marks: Record<string, FileMark> = {}
  for (const file of files)
    if (watchedFile(file, picked))
      marks[file.key] = { digest: file.digest, group: watchOf(file.kind), title: file.path }
  if (picked.includes('documents'))
    for (const rule of knowledge)
      marks[`biblioteca:${rule.id}`] = {
        digest: digest(JSON.stringify(knownParts(rule))),
        group: 'rules',
        title: `Biblioteca · ${shorten(rule.title, 80)}`,
      }
  if (picked.includes('tickets'))
    for (const { id, acceptanceCriteria } of tickets)
      if (acceptanceCriteria.length)
        marks[`chamado:${id}`] = {
          digest: digest(JSON.stringify(acceptanceCriteria)),
          group: 'rules',
          title: `Chamado ${id}`,
        }
  return marks
}

/** A contract that cannot be understood keeps its last reading, instead of looking empty. */
function brokenContracts(files: readonly SourceFile[], gaps: string[]) {
  return files.flatMap((file) => {
    if (file.kind !== 'contract') return []
    try {
      strictJson(file.content.replace(/^\uFEFF/u, ''))
      return []
    } catch {
      gaps.push(
        `${file.path} não é um JSON válido ou repete uma chave. A última leitura foi mantida.`,
      )
      return [file.key]
    }
  })
}

/** Read the material once into areas, rules, cases and questions. */
export function deriveDraft(material: Material, picked: readonly SourceGroup[]): Draft {
  const gaps = [...material.gaps]
  const chosen = material.files.filter((file) => isPicked(file, picked))
  const broken = brokenContracts(chosen, gaps)
  const files = chosen.filter((file) => !broken.includes(file.key))
  const { areas, documented, gaps: areaGaps } = findAreas(files, picked)
  gaps.push(...areaGaps)
  const nothing: Derived = { rules: [], cases: [] }
  const documents = picked.includes('documents')
  const written = documents ? documentCases(areas, files) : { ...nothing, gaps: [] }
  gaps.push(...written.gaps)
  const parts = [
    picked.includes('contract') ? contractCases(areas, files) : nothing,
    written,
    documents ? knowledgeCases(areas, material.knowledge) : nothing,
    picked.includes('tickets') ? ticketCases(areas, material.tickets) : nothing,
  ]
  const cases = [...parts.flatMap((part) => part.cases), ...undocumented(areas, documented)]
  const lost = cases.some((item) => item.area === unplacedArea.id)
  return {
    areas: lost ? [...areas, unplacedArea] : areas,
    rules: parts.flatMap((part) => part.rules),
    cases: [...cases, ...silentAreas(areas, cases)],
    files: marksOf(material, picked),
    gaps,
    unread: [...material.unread, ...broken],
  }
}
