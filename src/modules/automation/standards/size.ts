import { syntaxProblem } from './ast.js'
import { inspectSources } from './files.js'
import { specParser } from './fixtures.js'
import type { Finding, Selection, Source } from './model.js'
import { applyExceptions, readExceptions } from './size-exceptions.js'
import {
  codeLines,
  type MeasuredFunction,
  type MeasuredTest,
  measureFunctions,
  measureSpec,
} from './size-measure.js'
import { type Candidate, LIMITATIONS, LINE_RULE, THRESHOLDS } from './size-rules.js'
import { inspectSupport } from './size-support.js'

type Parser = ReturnType<typeof specParser>

function functionCandidates(file: string, functions: MeasuredFunction[]): Candidate[] {
  return functions.map(({ name, line, lines }) => ({
    metric: 'function-lines',
    file,
    line,
    names: [name],
    value: lines,
  }))
}

function inspectSpec(source: Source, parse: Parser, selection: Selection, problems: Finding[]) {
  const parsed = parse(source)
  const invalid = syntaxProblem(parsed)
  if (invalid) {
    problems.push(invalid)
    return []
  }
  const { file } = source
  const { registrations, runnerCallbacks } = measureSpec(parsed, selection.profile, problems)
  const lines = codeLines(parsed.source, [parsed.source])
  const tests: MeasuredTest[] = registrations.flatMap((item) => item.tests)
  const candidates: Candidate[] = [
    { metric: 'spec-lines', file, names: [], value: lines },
    { metric: 'spec-cases', file, names: [], value: tests.length },
    ...registrations.map((item): Candidate => ({
      metric: 'test-lines',
      file,
      line: item.line,
      names: item.tests.flatMap(({ id }) => (id === null ? [] : [id])),
      value: item.lines,
    })),
    ...functionCandidates(file, measureFunctions(parsed.source, runnerCallbacks)),
  ]
  return [{ report: { file, lines, cases: tests.length, tests }, candidates }]
}

function order(left: Candidate, right: Candidate) {
  const byFile = left.file < right.file ? -1 : Number(left.file > right.file)
  const byLine = (left.line ?? 0) - (right.line ?? 0)
  return byFile || byLine || (left.metric < right.metric ? -1 : Number(left.metric > right.metric))
}

function summaryOf(findings: ReturnType<typeof applyExceptions>['findings']) {
  return {
    findings: findings.length,
    open: findings.filter(({ status }) => status === 'open').length,
    justified: findings.filter(({ status }) => status === 'justified').length,
    attention: findings.filter(({ level }) => level === 'attention').length,
    high: findings.filter(({ level }) => level === 'high').length,
  }
}

/** Measure the sizes of specs and support sources and report advisory findings, without writing. */
export async function sizeStandards(selection: Selection, exceptionsPath?: string) {
  const exceptions = await readExceptions(selection.project, exceptionsPath)
  const problems: Finding[] = []
  const sources = inspectSources(selection, problems)
  const parse = specParser(selection.project, selection.profile, selection.specRoot)
  const specs = sources.flatMap((source) => inspectSpec(source, parse, selection, problems))
  const support = inspectSupport(selection, problems)
  const candidates: Candidate[] = [
    ...specs.flatMap((spec) => spec.candidates),
    ...support.flatMap(({ file, lines, functions }): Candidate[] => [
      { metric: 'support-lines', file, names: [], value: lines },
      ...functionCandidates(file, functions),
    ]),
  ]
  const { findings, unusedExceptions } = applyExceptions(candidates.sort(order), exceptions)
  const summary = summaryOf(findings)
  return {
    schema: 1,
    project: selection.project,
    profile: selection.profile,
    specRoot: selection.specRoot,
    status: summary.open || problems.length ? 'attention' : 'within-guidance',
    advisory: true,
    thresholds: THRESHOLDS,
    lineRule: LINE_RULE,
    summary: {
      specs: specs.length,
      supportFiles: support.length,
      cases: specs.reduce((sum, spec) => sum + spec.report.cases, 0),
      ...summary,
      problems: problems.length,
    },
    specs: specs.map((spec) => spec.report),
    support,
    findings,
    unusedExceptions,
    problems,
    limitations: LIMITATIONS,
  }
}
