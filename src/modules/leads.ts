import { boundedText, redact, safeRelative, scopedPath } from '../context/safety.js'
import { isTest } from '../context/sources.js'
import type { Priority } from '../contracts/planning.js'

interface Operation {
  name: string
  priority?: Priority
}

export interface Position {
  file: string
  line: number
}
interface Lead extends Position {
  try: string
  score: number
  definition?: { line: number; parameters?: number }
}

// Clues only. Never execute a source, infer an expected value or award coverage.
const patterns: [RegExp, string][] = [
  [
    /\b(?:round|floor|ceil|trunc|toFixed|parseInt|Math\.abs)\s*\(/i,
    'Compare uma transformação direta com duas etapas equivalentes. Varie a fração e o sinal na fronteira.',
  ],
  [
    /\b(?:slice|substring|substr|split|trim|replace|normalize|lowercase|uppercase|toLowerCase|toUpperCase)\s*\(/i,
    'Mantenha o significado e varie a representação. Procure perda de informação antes da validação.',
  ],
  [
    /\b(?:sort|filter|findIndex|find|reduce|distinct|groupBy|indexOf)\s*\(/i,
    'Varie ordem, empates e repetição. Confira identidade e multiplicidade além da quantidade.',
  ],
  [
    /\b(?:cache|getOrDefault|memoize|memoized|invalidate|reset|rollback|restore|undo|release)\b/i,
    'Chegue ao mesmo estado por dois históricos e compare a próxima operação após nova leitura.',
  ],
  [
    /\b(?:await|Promise\.all|debounce|throttle|setTimeout|subscribe)\b/,
    'Compare execução isolada e sobreposta. Observe a conclusão e o estado persistido.',
  ],
  [
    /(?:\?\?|\|\||\bis(?:Null|Empty|Blank)\b|(?:===?|!==?)\s*(?:null|undefined|false|0)\b)/,
    'Separe a opção omitida de um valor explícito válido que possa ser confundido com ausência.',
  ],
  [
    /(?:[<>]=?\s*-?\d|\b(?:min|max|clamp)\s*\()/i,
    'Prove os dois lados do limite e a igualdade. Combine o limite com outra configuração permitida.',
  ],
  [
    /\b(?:RegExp|regex|fullmatch|matches)\b|\.test\s*\(|\/\^/,
    'Altere só uma parte da entrada válida. Confira se a regra vale para o valor inteiro ou só para um trecho.',
  ],
]
const key = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')

// Only rank clues, never infer reachability or a missing test from a text match.
const rank = { high: 3, medium: 2, low: 1 }
const priorities = [4, 3, 3, 4, 1, 3, 4, 3]
const terms = (line: string) =>
  (line.match(/[\p{L}\p{N}_$]+(?:\.[\p{L}\p{N}_$]+)*/gu) ?? []).flatMap((word) =>
    word.includes('.') ? [key(word), ...word.split('.').map(key)] : [key(word)],
  )
const skip = (line: string) => !line || /^(?:\/\/|\/\*|\*|#|import\b|from\b)/.test(line)

// Locate a likely entry point. Deliberately skip complex signatures instead of
// deriving argument names, values or a contract from arbitrary source text.
function declaration(line: string, index: number, operations: Map<string, Operation>) {
  const match =
    line.match(
      /^(?:(?:export|default|async|static|public|private|protected)\s+)*(?:function|def|fun|fn|func)\s+([\w$]+)\s*\(([^()]*)\)/,
    ) ??
    line.match(
      /^(?:(?:export|const|let|var)\s+)*(?:[\w$]+\.)*([\w$]+)\s*[:=]\s*(?:async\s+)?(?:function(?:\s+[\w$]+)?\s*)?\(([^()]*)\)\s*(?:=>|\{)/,
    ) ??
    line.match(/^(?:(?:async|static)\s+)*([\w$]+)\s*\(([^()]*)\)\s*\{/)
  const name = match?.[1]
  const argumentsText = match?.[2]
  if (
    name === undefined ||
    argumentsText === undefined ||
    /^(?:if|switch|while|catch|for|when|with)$/.test(name)
  )
    return undefined
  const args = argumentsText.trim()
  const parameters = !args
    ? 0
    : /^[\w$]+(?:\s*,\s*[\w$]+)*$/.test(args)
      ? args.split(',').length
      : undefined
  return {
    op: operations.get(key(name)),
    index,
    definition: { line: index + 1, ...(parameters !== undefined && { parameters }) },
  }
}

function decision(line: string) {
  const kind = patterns.findIndex(([pattern]) => pattern.test(line))
  const branch = /\b(?:if|when|case|unless)\b|\?(?![?.])/.test(line)
  if (kind < 0 && !branch) return undefined
  const combined = branch && /&&|\|\||\b(?:and|or)\b/.test(line)
  return {
    kind: combined ? ('joint' as const) : kind,
    score: (priorities[kind] ?? 2) + Number(branch) + 3 * Number(combined),
    try: combined
      ? 'Mude cada condição separadamente e depois em conjunto. Confira o efeito que distingue os caminhos.'
      : (patterns[kind]?.[1] ??
        'Isole a condição que muda a decisão e compare os dois resultados previstos.'),
  }
}

type Operations = Map<string, Operation>
type OperationIndex = { operations: Operations; modules: Map<string, Operations> }
interface SourceFile {
  file: string
  owner: Operation | undefined
  methods: Operations | undefined
  test: boolean
  score: number
}

function indexOperations(catalog: Operation[]): OperationIndex {
  const operations = new Map<string, Operation>(),
    modules = new Map<string, Map<string, Operation>>()
  for (const op of catalog) {
    const id = key(op.name)
    if (id.length >= 3 && !operations.has(id)) operations.set(id, op)
    const parts = op.name.split('.')
    if (parts.length === 2 && parts.every((p) => /^[\p{L}_$][\p{L}\p{N}_$]*$/u.test(p))) {
      const [moduleName, method] = parts.map(key)
      if (moduleName === undefined || method === undefined) continue
      const methods = modules.get(moduleName) ?? new Map<string, Operation>()
      methods.set(method, op)
      modules.set(moduleName, methods)
    }
  }

  return { operations, modules }
}

function identifySource(file: string, { operations, modules }: OperationIndex): SourceFile {
  const parts = file.split('/')
  const stem = (parts.at(-1) ?? '').replace(/\.[^.]+$/, '').replace(/[._-](test|spec|e2e)$/i, '')
  const parent = stem === 'index' && parts.length > 1 ? key(parts.at(-2) ?? '') : undefined
  const owner = operations.get(key(stem)) ?? (parent ? operations.get(parent) : undefined)
  const methods = modules.get(key(stem)) ?? (parent ? modules.get(parent) : undefined)
  const related = [...(methods?.values() ?? []), ...(owner ? [owner] : [])]
  const score = Math.max(0, ...related.map((op) => rank[op.priority ?? 'medium'] ?? 2))

  return { file, owner, methods, test: isTest(file), score }
}

function rankedFiles(sources: unknown[], index: OperationIndex) {
  const files = new Set(sources.slice(0, 4096).map((entry) => safeRelative(entry)))
  const ranked: SourceFile[] = []
  for (const file of files) {
    if (
      !file ||
      file.startsWith('.qa/') ||
      !/\.(?:[cm]?[jt]sx?|py|rb|php|java|kt|cs|go|rs|vue|svelte)$/i.test(file)
    )
      continue

    ranked.push(identifySource(file, index))
  }
  ranked.sort((a, b) => b.score - a.score)
  const tests = ranked.filter((f) => f.test).slice(0, 8)
  const code = ranked.filter((f) => !f.test).slice(0, 32 - tests.length)

  return [...tests, ...code]
}

type LeadChoices = Map<Operation, Map<number | 'joint', Lead>>
type Entry = NonNullable<ReturnType<typeof declaration>>
type Nearby = { op: Operation; index: number }
interface Location {
  entry: Entry | undefined
  nearby: Nearby | undefined
}

function* lines(text: string) {
  for (const [index, raw] of text.split(/\r?\n/).slice(0, 3000).entries()) {
    const line = raw.trim().slice(0, 500)
    if (!skip(line)) yield { line, index }
  }
}

function indexTest(
  text: string,
  file: string,
  operations: Operations,
  references: Map<Operation, Position>,
) {
  for (const { line, index } of lines(text)) {
    for (const word of terms(line)) {
      const op = operations.get(word)
      if (op && !references.has(op)) references.set(op, { file, line: index + 1 })
    }
  }
}

function lineMatch(
  line: string,
  index: number,
  operations: Operations,
  previous: Nearby | undefined,
) {
  const op = terms(line)
    .map((word) => operations.get(word))
    .find((item) => item !== undefined)
  return op ? { op, index } : previous
}

function locationOwner(
  location: Location,
  owner: Operation | undefined,
  operations: Operations,
  { index, line }: { index: number; line: string },
) {
  const { entry } = location
  if (entry?.op && index - entry.index < 28)
    return { op: entry.op, bonus: 10, definition: entry.definition }
  // After any declaration the file name alone no longer identifies the operation.
  if (owner) return entry ? undefined : { op: owner, bonus: 1 }
  const nearby = lineMatch(line, index, operations, location.nearby)
  location.nearby = nearby
  if (nearby && index - nearby.index <= 5) return { op: nearby.op, bonus: 0 }
  return undefined
}

function rankDecision(
  choices: LeadChoices,
  owner: NonNullable<ReturnType<typeof locationOwner>>,
  position: Position,
  line: string,
) {
  const hint = decision(line)
  if (!hint) return
  const { op, bonus, definition } = owner
  const options = choices.get(op) ?? new Map<number | 'joint', Lead>()
  choices.set(op, options)
  const score = hint.score + bonus
  if (score > (options.get(hint.kind)?.score ?? -1)) {
    options.set(hint.kind, { ...position, try: hint.try, score, ...(definition && { definition }) })
  }
}

function indexCode(
  text: string,
  { file, owner, methods }: SourceFile,
  operations: Operations,
  choices: LeadChoices,
) {
  // Resolve bare method declarations only inside their owning module.
  const definitions = methods ? new Map([...operations, ...methods]) : operations
  const location: Location = { entry: undefined, nearby: undefined }
  for (const { line, index } of lines(text)) {
    const signature = declaration(line, index, definitions)
    if (signature) {
      location.entry = signature
      location.nearby = undefined
    }
    const operation = locationOwner(location, owner, operations, { line, index })
    if (operation) rankDecision(choices, operation, { file, line: index + 1 }, line)
  }
}

function selectLeads(choices: LeadChoices, references: Map<Operation, Position>) {
  const best = []
  for (const [op, options] of choices) {
    const [first, second] = [...options.values()].sort((a, b) => b.score - a.score)
    if (!first) continue
    const { score, ...lead } = first
    const other =
      second && second.score >= 3 && (!lead.definition || second.definition)
        ? { file: second.file, line: second.line, try: second.try }
        : undefined
    const testRef = references.get(op)
    best.push({
      priority: rank[op.priority ?? 'medium'] ?? 2,
      score,
      lead: {
        operation: op.name,
        ...lead,
        ...(other && { other }),
        ...(testRef && { testRef }),
      },
    })
  }
  return best
    .sort((a, b) => b.priority - a.priority || b.score - a.score)
    .slice(0, 12)
    .map((x) => x.lead)
}

/** Rank text-based leads in the mission's authorized source files. */
export async function findLeads({
  root,
  mission,
  state,
}: {
  root: string
  mission: { sources?: unknown }
  state: { operations?: Operation[] }
}) {
  if (!Array.isArray(mission.sources) || !state.operations?.length) return []

  const index = indexOperations(state.operations)
  if (!index.operations.size) return []
  const references = new Map<Operation, Position>()
  const choices: LeadChoices = new Map()
  for (const source of rankedFiles(mission.sources, index)) {
    let text
    try {
      text = redact(await boundedText(await scopedPath(root, source.file), 256 * 1024))
    } catch {
      // A missing or unreadable source contributes no evidence.
      continue
    }
    if (source.test) indexTest(text, source.file, index.operations, references)
    else indexCode(text, source, index.operations, choices)
  }
  return selectLeads(choices, references)
}
