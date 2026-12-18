import { measurementInputIssues, measurementOutputIssues } from './measurement-integrity.js'

interface SemanticRule {
  input(value: unknown): string[]
  output(input: unknown, output: unknown): string[]
}

// Draft-07 contracts cannot compare fields. A skill whose contract depends on cross-field
// arithmetic registers the rule set here so every evaluation entrypoint applies it.
const rules = new Map<string, SemanticRule>([
  ['qa-avaliar-skill', { input: measurementInputIssues, output: measurementOutputIssues }],
])

/** List cross-field violations in a schema-valid skill input. Unregistered skills have none. */
export function semanticInputIssues(skill: string, input: unknown) {
  return rules.get(skill)?.input(input) ?? []
}

/** List cross-field violations of a schema-valid output against the input it answers. */
export function semanticOutputIssues(skill: string, input: unknown, output: unknown) {
  return rules.get(skill)?.output(input, output) ?? []
}
