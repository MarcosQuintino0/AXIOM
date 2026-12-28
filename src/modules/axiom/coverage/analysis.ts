/**
 * What an agent receives and what is accepted from it. The agent only sees the documents and the
 * screens that changed. A suggestion becomes a case when it quotes a sentence that the document
 * states without a doubt. The others are questions, because only a person confirms a rule.
 */
import { redact } from '../../../context/safety.js'
import { isRecord } from '../../../contracts/record.js'
import type { AgentCall } from '../claude-agent.js'
import { mayRead, sharedAreas, sharedCases } from './consent.js'
import { casesOf, isDefined, isSuperseded, readingMark } from './match-rules.js'
import {
  alike,
  contradicts,
  disagree,
  type Evidence,
  evidenceOf,
  invents,
  names,
  type Reading,
  readingOf,
  repeats,
  safeSteps,
} from './match-text.js'
import { type Area, type Case, type CoverageMap, fold, idOf, type Rule } from './model.js'
import { doubtCase, plain, ruleOf } from './rule-cases.js'
import type { SourceFile } from './sources.js'
import { shorten } from './words.js'

const limits = { file: 40_000, total: 120_000, areas: 200, cases: 400, tests: 400 }

const system = `Você é um analista de QA que completa um mapa de cobertura de testes. Responda em português do Brasil, em frases curtas.
Use somente o material recebido. Não use ferramentas e não suponha regras.
- "cases": um caso por regra escrita em um documento. "quote" é uma cópia literal e contínua da frase inteira do documento, com as condições e exceções. "expected" repete a regra sem acrescentar valores. "steps" traz de 2 a 6 passos concretos para uma pessoa executar.
- Código mostra o que o produto faz, nunca o que ele deveria fazer. O que só aparece no código vai para "questions".
- Hipótese, rascunho, pergunta, regra revogada e regra que contraria outra também vão para "questions".
- "questions": o que falta para saber o resultado esperado.
- "links": testes existentes que parecem conferir um caso, pelo título.
- "findings": o que mudou de sentido em cada documento lido e o que ficou sem confirmação.
- Não repita casos de "known". Não diga que um teste foi executado, passou ou falhou.`

const text = { type: 'string' }
const list = (properties: Record<string, object>) => ({
  type: 'array',
  items: {
    type: 'object',
    additionalProperties: false,
    required: Object.keys(properties),
    properties,
  },
})
const schema = {
  type: 'object',
  additionalProperties: false,
  required: ['cases', 'questions', 'links', 'findings'],
  properties: {
    cases: list({
      ...{ area: text, title: text, why: text, steps: { type: 'array', items: text } },
      ...{ expected: text, source: text, quote: text },
      risk: { type: 'string', enum: ['high', 'medium', 'low'] },
    }),
    questions: list({ area: text, title: text, missing: text, source: text }),
    links: list({ case: text, file: text, title: text }),
    findings: list({ source: text, text }),
  },
}

/** Sources that an agent may read and that changed after the last analysis. */
export const unanalysed = (map: CoverageMap, files: readonly SourceFile[]) =>
  files.filter(
    (file) => map.files[file.key] && map.analysed[file.key] !== file.digest && mayRead(map, file),
  )

export interface Question {
  call: AgentCall
  /** Sources whose text goes to the agent. The others wait for the next update. */
  sent: SourceFile[]
  waiting: number
}

/** Prepare one question with the changed sources that fit. Nothing else of the product is sent. */
export function questionFor(map: CoverageMap, changed: readonly SourceFile[]): Question {
  const allowed = changed.filter((file) => mayRead(map, file))
  const ordered = allowed.toSorted(
    (a, b) => Number(b.kind === 'document') - Number(a.kind === 'document'),
  )
  const sent: SourceFile[] = []
  let size = 0
  for (const file of ordered) {
    const length = Buffer.byteLength(file.content)
    if (length > limits.file || size + length > limits.total) continue
    size += length
    sent.push(file)
  }
  const context = {
    sources: sent.map((file) => ({
      id: file.key,
      kind: file.kind === 'document' ? 'document' : 'code',
      text: redact(file.content),
    })),
    areas: sharedAreas(map)
      .slice(0, limits.areas)
      .map(({ id, name, module, detail }) => ({
        ...{ id, name: redact(name), module: redact(module), detail: redact(detail) },
      })),
    known: sharedCases(map)
      .slice(0, limits.cases)
      .map(({ id, area, title, expected }) => ({
        ...{ id, area, title: redact(title), expected: redact(expected) },
      })),
    tests: map.tests
      .slice(0, limits.tests)
      .map(({ file, title }) => ({ file, title: redact(title) })),
  }
  // Both adapters accept 200,000 bytes including JSON escaping. Keep sources ahead of hints.
  let remaining = 199_900
  for (const rows of [context.sources, context.areas, context.known, context.tests]) {
    const cut = rows.findIndex((row) => {
      const bytes = Buffer.byteLength(JSON.stringify(row)) + 1
      if (bytes > remaining) return true
      remaining -= bytes
      return false
    })
    if (cut >= 0) rows.length = cut
  }
  sent.length = context.sources.length
  const call: AgentCall = { role: 'coordinator', system, context: JSON.stringify(context), schema }
  return { call, sent, waiting: allowed.length - sent.length }
}

const words = (value: unknown, max: number) =>
  typeof value === 'string' ? redact(value).replaceAll(/\s+/g, ' ').trim().slice(0, max) : ''
const items = (answer: Record<string, unknown>, name: string): Record<string, unknown>[] => {
  const value = answer[name]
  return Array.isArray(value) ? value.filter(isRecord).slice(0, 200) : []
}
/** Suggestions outside the agreed shape, or after the last one that is read. */
const unreadable = (answer: Record<string, unknown>, name: string) => {
  const value = answer[name]
  return Array.isArray(value) ? value.length - items(answer, name).length : 0
}

/** Whether the document has this sentence, ignoring accents, marks and spaces. */
const quotes = (file: SourceFile | undefined, quote: string) =>
  !!file && fold(quote).length >= 12 && fold(plain(file.content)).includes(fold(plain(quote)))

export interface Applied {
  cases: number
  questions: number
  /** Known questions that gained a screen to check. They are not new cases or new questions. */
  places: number
  links: number
  /** Suggestions left out, because nothing in the sources supports them. */
  refused: number
}
interface Work {
  map: CoverageMap
  sent: ReadonlyMap<string, SourceFile>
  readings: Map<string, Reading>
  done: Applied
}

const areaOf = ({ map }: Work, value: unknown): Area | undefined =>
  map.areas.find((area) => area.id === value && area.path)

const repeated = ({ map }: Work, area: Area, title: string) =>
  map.cases.some((item) => item.area === area.id && alike(item.title, title))

function evidenceFor({ readings }: Work, file: SourceFile, quote: string) {
  const reading = readings.get(file.key) ?? readingOf(file)
  readings.set(file.key, reading)
  return evidenceOf(reading, quote)
}

function question(work: Work, area: Area, title: string, missing: string) {
  if (!title || repeated(work, area, title)) return
  const kind = `agent:${idOf('q', title)}`
  const next = 'Confirme a regra com quem cuida do produto e registre o resultado esperado.'
  work.map.cases.push({
    ...doubtCase(area, undefined, { kind, title, missing, next }),
    origin: 'agent',
  })
  work.done.questions++
}

interface Suggestion {
  area: Area
  title: string
  why: string
  steps: string[]
  expected: string
  risk: Case['risk']
}

function readSuggestion(work: Work, value: Record<string, unknown>): Suggestion | undefined {
  const area = areaOf(work, value.area)
  const title = shorten(words(value.title, 200))
  const steps = (Array.isArray(value.steps) ? value.steps : [])
    .map((step) => words(step, 300))
    .filter(Boolean)
    .slice(0, 8)
  if (!area || !title || !steps.length) return undefined
  const risk = value.risk === 'high' || value.risk === 'low' ? value.risk : 'medium'
  const why = words(value.why, 400)
  return { area, title, why, steps, expected: words(value.expected, 500), risk }
}

/** The reason never brings a value or a condition that the rule does not have. */
const whyOf = ({ why }: Suggestion, rule: string) =>
  why && !contradicts(why, rule) ? why : 'A documentação define este comportamento.'

/** The screen that an agent chose is only a suggestion. The rule stays a question there. */
function suggestPlace(item: Case, { area }: Suggestion): Case {
  return {
    ...item,
    area: area.id,
    origin: 'agent',
    missing: `${item.missing} A IA sugeriu ${area.name} (${area.detail}), sem prova na documentação.`,
    next: 'Confira se a regra vale nesta tela. Se valer, confirme o resultado esperado aqui.',
  }
}

/** A sentence already in the map only gains better steps. Its expected result does not change. */
function improve(work: Work, found: Suggestion, evidence: Evidence, file: SourceFile): boolean {
  const { map } = work
  const wanted = fold(evidence.text)
  const rules = map.rules.filter(
    (rule) => rule.origin === 'document' && rule.file === file.key && fold(rule.text) === wanted,
  )
  if (!rules.length) return false
  // The steps of a scenario are part of its rule, and a rule under review waits for the person.
  if (evidence.doubt || /\.feature$/i.test(file.path)) return true
  const open = new Set(
    map.decisions.filter((entry) => entry.status === 'pending').map((entry) => entry.rule),
  )
  const known = rules
    .filter((rule) => !open.has(rule.id))
    .flatMap((rule) => casesOf(map.cases, rule.id))
  const waiting = known.every((item) => item.kind === 'place' && !isDefined(item))
  const steps = safeSteps(found.steps, evidence.text)
  const why = whyOf(found, evidence.text)
  map.cases = map.cases.map((item) => {
    if (item.origin !== 'derived' || !known.includes(item)) return item
    if (waiting) {
      work.done.places++
      return suggestPlace(item, found)
    }
    return isDefined(item) && item.area === found.area.id ? { ...item, why, steps } : item
  })
  return true
}

/** A proposal that waits for the person, or that the person refused, is not a new rule. */
const isProposal = ({ map }: Work, file: SourceFile, sentence: string) =>
  map.decisions.some(
    (entry) =>
      entry.status !== 'accepted' &&
      entry.file === file.key &&
      fold(entry.proposal) === fold(sentence),
  )

/** Why a sentence of a document cannot enter as a confirmed rule. Empty when it can. */
function obstacleTo({ map }: Work, rule: Rule, { doubt }: Evidence) {
  const place = `${rule.title}, linha ${rule.line}: “${rule.text}”`
  if (doubt) return `${doubt} ${place}`
  // The screen comes from the agent, so another one is not a way around the decision.
  if (isSuperseded(map, rule)) return `Você já tinha trocado ou retirado esta regra. ${place}`
  const other = map.rules.find(
    (item) => disagree(item.text, rule.text) && casesOf(map.cases, item.id).some(isDefined),
  )
  if (!other) return ''
  return `Outra regra do mapa parece dizer algo diferente. ${place} A outra está em ${other.title}: “${other.text}”`
}

/** One case with the words of the document. The words of the agent only stay when they repeat it. */
function addCase(work: Work, found: Suggestion, rule: Rule) {
  const { area, risk } = found
  const literal = shorten(rule.text.replace(/[.\s]+$/, ''))
  const title = [found.title, literal].find(
    (option) => names(option, rule.text) && !repeated(work, area, option),
  )
  if (!title) return
  const kind = `agent:${idOf('s', title)}`
  work.map.rules.push(rule)
  work.map.cases.push({
    ...{ id: idOf('c', rule.id, kind), area: area.id, rule: rule.id, state: 'defined', kind },
    ...{ title, why: whyOf(found, rule.text), steps: safeSteps(found.steps, rule.text) },
    expected: repeats(found.expected, rule.text) ? found.expected : rule.text,
    ...{ input: '', missing: '', next: '', observed: '', risk, origin: 'agent' },
  })
  work.done.cases++
}

const unconfirmed = 'O agente não encontrou uma regra escrita que confirme o resultado esperado.'

function suggest(work: Work, value: Record<string, unknown>) {
  const found = readSuggestion(work, value)
  const file = work.sent.get(words(value.source, 500))
  const quote = words(value.quote, 600)
  if (!found || !file || !quotes(file, quote)) return void work.done.refused++
  const { area } = found
  if (file.kind !== 'document') return question(work, area, found.title, unconfirmed)
  const evidence = evidenceFor(work, file, quote)
  const { text: sentence, line, section } = evidence
  const title = file.path.split('/').at(-1) ?? file.path
  const missing = `${unconfirmed} ${title}, linha ${line}: “${sentence}”`
  if (invents(found.expected, sentence)) return question(work, area, found.title, missing)
  if (improve(work, found, evidence, file) || isProposal(work, file, sentence)) return
  const about = { text: sentence, file: file.key, title, line, section } as const
  const rule = ruleOf({ ...about, origin: 'document' })
  const obstacle = obstacleTo(work, rule, evidence)
  if (obstacle) return question(work, area, `Confirmar: ${shorten(sentence, 90)}`, obstacle)
  // An agent that changes a condition or a denial did not understand the sentence.
  if (!found.expected || contradicts(found.expected, sentence))
    return question(work, area, found.title, missing)
  addCase(work, found, rule)
}

/** A link from an agent is only a hint, until a person confirms it. */
function hint({ map, done }: Work, value: Record<string, unknown>) {
  const item = map.cases.find((entry) => entry.id === value.case && isDefined(entry))
  // The agent only saw the title without credentials, so two tests can look the same to it.
  const named = map.tests.filter(
    (entry) => entry.file === value.file && redact(entry.title) === value.title,
  )
  const [test] = named
  if (!item || !test || named.some(({ title }) => title !== test.title)) return void done.refused++
  const known = map.links.some(
    (link) => link.case === item.id && link.file === test.file && link.title === test.title,
  )
  if (known) return
  map.links.push({ case: item.id, file: test.file, title: test.title, status: 'suggested' })
  done.links++
}

/** The reason that the calculated reading gave stays above the words of the agent. */
function withReason(known: string, finding: string) {
  const [reason = ''] = known.split('\n')
  return reason.startsWith(readingMark) ? `${reason}\nIA: ${finding}` : finding
}

function explain({ map }: Work, value: Record<string, unknown>) {
  const finding = words(value.text, 600)
  if (!finding) return
  map.decisions = map.decisions.map((entry) =>
    entry.status === 'pending' && entry.file === value.source
      ? { ...entry, finding: withReason(entry.finding, finding) }
      : entry,
  )
}

/** Check every part of the answer and apply what the sources support. */
export function applyAnswer(
  map: CoverageMap,
  answer: unknown,
  sent: readonly SourceFile[],
): Applied | undefined {
  if (!isRecord(answer) || !Array.isArray(answer.cases)) return undefined
  const work: Work = {
    map,
    sent: new Map(sent.map((file) => [file.key, file])),
    readings: new Map(),
    done: { cases: 0, questions: 0, places: 0, links: 0, refused: 0 },
  }
  for (const part of ['cases', 'questions', 'links']) work.done.refused += unreadable(answer, part)
  for (const value of items(answer, 'cases')) suggest(work, value)
  for (const value of items(answer, 'questions')) {
    const area = areaOf(work, value.area)
    if (area) question(work, area, shorten(words(value.title, 200)), words(value.missing, 400))
    else work.done.refused++
  }
  for (const value of items(answer, 'links')) hint(work, value)
  for (const value of items(answer, 'findings')) explain(work, value)
  const spoken = new Set(
    map.cases.filter((item) => item.kind !== 'no-rule').map(({ area }) => area),
  )
  map.cases = map.cases.filter((item) => item.kind !== 'no-rule' || !spoken.has(item.area))
  for (const file of sent) map.analysed[file.key] = file.digest
  return work.done
}
