/**
 * Rules written in the documents of the product. The text of the rule is copied, never rephrased,
 * and it becomes the expected result only when it states a rule and its screen is known.
 */
import { type Guide, guideFor } from './case-guide.js'
import { type DocumentReading, proseRules } from './document-rules.js'
import { scenarioRules } from './document-scenarios.js'
import { type Doubt, outlineOf, type Statement } from './document-text.js'
import { type Area, type Case, idOf, type Rule, unplacedModule } from './model.js'
import type { SourceFile } from './sources.js'
import { shorten } from './words.js'

export { placeOf } from './document-place.js'
export { type Doubt, plain, type Statement } from './document-text.js'

const maxStatements = 2000

/** Holds the rules whose screen the documents do not say. */
export const unplacedArea: Area = {
  id: idOf('a', 'frontend', 'unplaced'),
  layer: 'frontend',
  module: unplacedModule,
  name: 'Regras sem tela definida',
  detail: 'A documentação não diz em qual tela conferir',
  path: '',
  file: '',
}

function readDocument(file: SourceFile): DocumentReading {
  if (/\.feature$/i.test(file.path))
    return scenarioRules(file, file.content.replace(/^\uFEFF/u, '').split(/\r?\n/))
  const outline = outlineOf(file.content)
  const parts = [
    proseRules(file, outline),
    ...outline.scenarios.map(({ lines, line }) => scenarioRules(file, lines, line)),
  ]
  return {
    statements: parts.flatMap(({ statements }) => statements),
    gaps: parts.flatMap(({ gaps }) => gaps),
  }
}

/** Everything that the documents state, in the order of the files, and what was left out. */
export function readDocuments(files: readonly SourceFile[]): DocumentReading {
  const statements: Statement[] = []
  const gaps: string[] = []
  for (const file of files) {
    if (file.kind !== 'document') continue
    const found = readDocument(file)
    const room = maxStatements - statements.length
    const left = found.statements.length - room
    statements.push(...found.statements.slice(0, room))
    gaps.push(...found.gaps)
    if (left > 0)
      gaps.push(`${file.path}: ${left} regra(s) fora do mapa, que lê até ${maxStatements} por vez.`)
  }
  return { statements, gaps }
}

/** Everything that the documents state, in the order in which it was written. */
export const documentStatements = (files: readonly SourceFile[]): Statement[] =>
  readDocuments(files).statements

/** The rule of a statement. The text is part of its name, unless the source gives a stable key. */
export function ruleOf(statement: Statement): Rule {
  const { text, file, title, line, section, origin, key } = statement
  const id = idOf('r', origin, file, key ?? text)
  return { id, text, file, title, line, section, origin, ...(key && { key }) }
}

/** A scenario keeps the steps that its document gives. */
const stepsFor = (area: Area, { steps }: Statement, guide: Guide): string[] =>
  steps?.length ? [`Abra ${area.name} (${area.detail}).`, ...steps] : guide.steps

const base = { input: '', missing: '', next: '', observed: '', origin: 'derived' } as const

/** A rule with a known place gives one case, with the text of the rule as the expected result. */
export function definedCase(area: Area, rule: Rule, statement: Statement, kind = 'rule'): Case {
  const guide = guideFor(area, statement.expected ?? statement.text)
  return {
    ...base,
    id: idOf('c', rule.id, kind),
    area: area.id,
    rule: rule.id,
    state: 'defined',
    kind,
    title: shorten(statement.text.replace(/[.\s]+$/, '')),
    why: guide.why,
    steps: stepsFor(area, statement, guide),
    expected: statement.expected ?? statement.text,
    risk: /n[ãa]o pode|m[áa]x(?:imo|\.)|nunca|proibid|recusa|bloqueia|impede|exige/i.test(
      statement.text,
    )
      ? 'high'
      : 'medium',
  }
}

/** Something that no source confirms. It never has an expected result. */
export function doubtCase(area: Area, rule: Rule | undefined, doubt: Doubt): Case {
  return {
    ...base,
    id: idOf('c', rule?.id ?? area.id, doubt.kind),
    area: area.id,
    ...(rule && { rule: rule.id }),
    state: 'question',
    kind: doubt.kind,
    title: doubt.title,
    why: 'Sem uma regra confirmada, uma sugestão pode transformar um erro atual em regra.',
    steps: [],
    expected: '',
    missing: doubt.missing,
    next: doubt.next,
    observed: doubt.observed ?? '',
    risk: 'medium',
  }
}
