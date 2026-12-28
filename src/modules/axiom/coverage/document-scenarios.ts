/** Scenarios of a `.feature` file. Each one already separates its steps from its result. */
import { redact } from '../../../context/safety.js'
import type { DocumentReading } from './document-rules.js'
import type { Doubt, Statement } from './document-text.js'
import type { SourceFile } from './sources.js'
import { shorten } from './words.js'

interface Step {
  text: string
  /** "E" and "Mas" repeat the part of the step before them. */
  part: 'given' | 'when' | 'then'
}
interface ExampleTable {
  /** A mark above the table is only for its rows. */
  tentative: boolean
  /** The first row has the names. */
  rows: string[][]
}
/** Values that fill a scenario once. */
interface Example {
  tentative: boolean
  values: ReadonlyMap<string, string>
}
interface Scenario {
  title: string
  line: number
  outline: boolean
  tentative: boolean
  background: Step[]
  steps: Step[]
  examples: ExampleTable[]
}

const headers = [
  ['feature', /^(?:funcionalidade|caracter[íi]stica|feature)\s*:\s*(.*)$/i],
  ['rule', /^(?:regra|rule)\s*:\s*(.*)$/i],
  ['background', /^(?:contexto|background)\s*:\s*(.*)$/i],
  ['outline', /^(?:esquema do cen[áa]rio|scenario (?:outline|template))\s*:\s*(.*)$/i],
  ['scenario', /^(?:cen[áa]rio|exemplo|scenario|example)\s*:\s*(.*)$/i],
  ['examples', /^(?:exemplos|cen[áa]rios|examples|scenarios)\s*:\s*(.*)$/i],
] as const
type Header = (typeof headers)[number][0]

const parts = [
  ['given', /^(?:dado|dada|dados|dadas|given)\s/i],
  ['when', /^(?:quando|when)\s/i],
  ['then', /^(?:ent[ãa]o|then)\s/i],
] as const
const keyword = /^(?:dado|dada|dados|dadas|given|quando|when|ent[ãa]o|then|e|mas|and|but|\*)\s+/i
const tentativeTag =
  /^@(?:wip|draft|todo|pending|rascunho|pendente|proposta|hip[óo]tese|revogad[oa])$/i
const maxText = 4000

class ScenarioReader {
  readonly list: Scenario[] = []
  feature = ''
  private mode: Header = 'feature'
  private tags: string[] = []
  private inRule = false
  private readonly tentative = { feature: false, rule: false }
  private readonly background: { feature: Step[]; rule: Step[] } = { feature: [], rule: [] }
  /** Mark that ends the block of text of a step. */
  private quote = ''

  /** Steps that the next line adds to. */
  private get steps(): Step[] | undefined {
    if (this.mode === 'background') return this.background[this.inRule ? 'rule' : 'feature']
    return this.mode === 'scenario' || this.mode === 'outline' ? this.list.at(-1)?.steps : undefined
  }

  private begin(title: string, line: number, tentative: boolean) {
    const { background } = this
    this.list.push({
      title: title || this.feature || 'Cenário sem título',
      line,
      outline: this.mode === 'outline',
      tentative: tentative || this.tentative.feature || this.tentative.rule,
      background: [...background.feature, ...background.rule],
      steps: [],
      examples: [],
    })
  }

  private header(kind: Header, title: string, line: number) {
    const tentative = this.tags.some((tag) => tentativeTag.test(tag))
    this.tags = []
    this.mode = kind
    if (kind === 'feature') {
      this.feature = title
      this.tentative.feature = tentative
    } else if (kind === 'rule') {
      // A background inside a rule is only for the scenarios of that rule.
      this.inRule = true
      this.background.rule = []
      this.tentative.rule = tentative
    } else if (kind === 'examples') this.list.at(-1)?.examples.push({ tentative, rows: [] })
    else if (kind !== 'background') this.begin(title, line, tentative)
  }

  /** Tables, blocks of text and broken lines belong to the step above them. */
  private extend(text: string, separator = ' ') {
    const step = this.steps?.at(-1)
    if (step) step.text += separator + text
  }

  private row(line: string) {
    const cells = line
      .replaceAll(/^\||\|$/g, '')
      .split('|')
      .map((cell) => cell.trim())
    if (this.mode === 'examples') this.list.at(-1)?.examples.at(-1)?.rows.push(cells)
    else this.extend(`| ${cells.join(' | ')} |`)
  }

  private step(text: string) {
    if (!keyword.test(text)) return this.extend(text)
    const { steps } = this
    const own = parts.find(([, words]) => words.test(text))?.[0]
    steps?.push({ text, part: own ?? steps.at(-1)?.part ?? 'given' })
  }

  /** Lines of a block of text are content, even when they look like a step. */
  private inQuote(text: string) {
    const quote = /^(?:"""|```)/.exec(text)?.[0] ?? ''
    if (!this.quote) {
      this.quote = quote
      return !!quote
    }
    if (quote === this.quote) this.quote = ''
    else this.extend(text)
    return true
  }

  read(source: string, line: number) {
    const text = redact(source).trim()
    if (this.inQuote(text) || !text || text.startsWith('#')) return
    if (text.startsWith('@')) this.tags.push(...text.split(/\s+/))
    else if (text.startsWith('|')) this.row(text)
    else {
      const header = headers.find(([, name]) => name.test(text))
      if (header) this.header(header[0], text.replace(/^[^:]*:\s*/, ''), line)
      else this.step(text)
    }
  }
}

function doubtOf(
  scenario: Scenario,
  example: Example,
  text: string,
  expected: string,
): Doubt | undefined {
  const { title, tentative, outline, examples } = scenario
  const open = (outline || examples.length > 0) && /<[^<>\s][^<>]*>/.test(text)
  const checks: readonly (readonly [string, boolean, string])[] = [
    ['tentative', tentative, 'O cenário está marcado como provisório.'],
    ['tentative', example.tentative, 'Os exemplos estão marcados como provisórios.'],
    ['no-result', !expected, 'O cenário não diz qual resultado esperar.'],
    ['incomplete', open, 'O cenário usa um valor que os exemplos não informam.'],
    [
      'redacted',
      text.includes('[REDACTED]'),
      'Parte do cenário parece uma credencial e foi escondida.',
    ],
    [
      'long',
      text.length > maxText,
      `O cenário passa de ${maxText} caracteres e aparece só em parte.`,
    ],
  ]
  const [kind, , missing = ''] = checks.find(([, found]) => found) ?? []
  const next = 'Complete o cenário na documentação ou confirme o resultado com o produto.'
  return kind ? { kind, title: `Confirmar: ${shorten(title, 90)}`, missing, next } : undefined
}

/** Values of each example, or one empty set when the scenario has no examples. */
function examplesOf({ examples }: Scenario): Example[] {
  const filled = examples.flatMap(({ tentative, rows: [names = [], ...rows] }) =>
    rows.map((row) => ({
      tentative,
      values: new Map(row.map((value, index) => [names[index] ?? '', value])),
    })),
  )
  if (filled.length) return filled
  const tentative = examples.length > 0 && examples.every((table) => table.tentative)
  return [{ tentative, values: new Map() }]
}

function statementOf(
  file: SourceFile,
  feature: string,
  scenario: Scenario,
  example: Example,
): Statement {
  const fill = (text: string) =>
    text.replaceAll(/<([^<>]+)>/g, (mark, name: string) => example.values.get(name.trim()) ?? mark)
  const title = fill(scenario.title)
  const steps = scenario.steps.map(({ text, part }) => ({ text: fill(text), part }))
  const results = steps.filter(({ part }) => part === 'then')
  const expected = results.map(({ text }) => text.replace(keyword, '')).join(' ')
  // A result in the middle is checked before the next action, so it also stays in the steps.
  const end = steps.findLastIndex(({ part }) => part !== 'then') + 1
  const actions = [...scenario.background.map(({ text }) => fill(text))]
  actions.push(...steps.slice(0, end).map(({ text }) => text))
  // The steps are part of the rule: another condition with the same result is another rule.
  const text = [`${title}: ${expected}`, ...actions].join(' · ')
  const doubt = doubtOf(scenario, example, text, expected)
  const action = steps.filter(({ part }) => part === 'when').map((step) => step.text)
  return {
    ...{ text: text.slice(0, maxText), line: scenario.line, steps: actions, expected },
    ...{ file: file.key, title: file.path.split('/').at(-1) ?? file.path, origin: 'document' },
    ...{ section: title, parents: feature ? [feature] : [] },
    about: [title, ...action, expected].join(' '),
    ...(doubt && { doubt }),
  }
}

/** Scenarios written in these lines, with one statement for each example. */
export function scenarioRules(
  file: SourceFile,
  lines: readonly string[],
  first = 1,
): DocumentReading {
  const reader = new ScenarioReader()
  for (const [index, line] of lines.entries()) reader.read(line, first + index)
  const statements = reader.list.flatMap((scenario) =>
    examplesOf(scenario).map((example) => statementOf(file, reader.feature, scenario, example)),
  )
  const empty = !statements.length && lines.some((line) => line.trim())
  const gap = `${file.path} não tem cenários que o mapa reconheça em português ou inglês.`
  return { statements, gaps: empty ? [gap] : [] }
}
