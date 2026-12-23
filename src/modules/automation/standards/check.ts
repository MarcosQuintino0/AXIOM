import ts from 'typescript'

import { at, calls, type Syntax } from './ast.js'
import { checkBehavior } from './behavior.js'
import { inspectSources } from './files.js'
import { specParser } from './fixtures.js'
import type { Finding, Selection, Source, TestCase } from './model.js'
import { finding } from './model.js'
import { checkDeclaration, checkDuplicates, checkFileName, checkHeader } from './names.js'
import { checkDocumentation } from './readme.js'
import { checkResidue } from './residue.js'

const PENDING_REVIEWS = [
  {
    rules: ['QA-01', 'QA-03', 'QA-05', 'QA-06'],
    task: 'Review behavior grouping, descriptions and the reasons documented in comments',
  },
  {
    rules: ['QA-07', 'QA-08', 'QA-09', 'QA-10', 'QA-11', 'QA-12'],
    task: 'Verify the current rule, independent expected value, main assertion and efficacy',
  },
  {
    rules: ['QA-13', 'QA-14', 'QA-16', 'QA-17', 'QA-18'],
    task: 'Reconcile the required runner inventory, exclusions, synchronization, test data and helpers',
  },
  {
    rules: ['QA-19', 'QA-20', 'QA-21', 'QA-22', 'QA-23', 'QA-24'],
    task: 'Verify declared sources, documentation, references, test revisions, attempts and expectation changes',
  },
  {
    rules: ['QA-25', 'QA-26', 'QA-27', 'QA-28', 'QA-29', 'QA-30'],
    task: 'Verify execution controls, terminal evidence, instability, risk, exceptions and reporting cost',
  },
]

function missingCases(file: Source['file'], needsDiscovery: boolean) {
  const problem = needsDiscovery
    ? {
        code: 'no-recognized-cases',
        severity: 'review' as const,
        message: 'Verify that the runner can discover executable cases in this spec',
      }
    : {
        code: 'empty-spec',
        severity: 'blocker' as const,
        message: 'Spec has no executable test declaration or registration call',
      }
  return finding({ rule: 'QA-13', ...problem }, { file })
}

function checkSpec(parsed: Syntax, selection: Selection, notes: Finding[], cases: TestCase[]) {
  const file = parsed.source.fileName
  checkFileName(file, selection, notes)
  const [invalid] = parsed.diagnostics
  if (invalid) {
    notes.push(
      finding(
        {
          rule: 'QA-25',
          code: 'invalid-spec-syntax',
          severity: 'blocker',
          message: 'Unable to parse spec (TS' + invalid.code + ')',
        },
        at(parsed.source, invalid.start ?? 0),
      ),
    )
    return { parsed: false, cases: 0 }
  }
  checkHeader(parsed.source, notes)
  let count = 0
  let needsDiscovery = parsed.source.statements.some(
    (node) => ts.isImportDeclaration(node) && !node.importClause,
  )
  for (const call of calls(parsed.source)) {
    const { isCase, declared, registration } = checkDeclaration(
      call,
      parsed,
      selection.profile,
      notes,
    )
    if (isCase) count++
    if (!registration) needsDiscovery = true
    if (declared) cases.push(declared)
    checkBehavior(call, parsed, selection.profile, notes)
  }
  if (!count) notes.push(missingCases(file, needsDiscovery))
  return { parsed: true, cases: count }
}

function order(left: Finding, right: Finding) {
  const byFile = left.file < right.file ? -1 : Number(left.file > right.file)
  return (
    byFile ||
    (left.line ?? 0) - (right.line ?? 0) ||
    (left.column ?? 0) - (right.column ?? 0) ||
    left.rule.localeCompare(right.rule)
  )
}

/** Check the explicitly selected sources and preserve all unresolved reviews. */
export function checkStandards(selection: Selection) {
  const findings: Finding[] = []
  const cases: TestCase[] = []
  const sources = inspectSources(selection, findings)
  if (!sources.length) {
    findings.push(
      finding(
        {
          rule: 'QA-13',
          code: 'empty-inventory',
          severity: 'blocker',
          message: 'No readable supported specs in the selected directory',
        },
        { file: selection.specRoot },
      ),
    )
  }
  const parse = specParser(selection.project, selection.profile)
  const inspected = sources.map((source) => checkSpec(parse(source), selection, findings, cases))
  checkDuplicates(cases, findings)
  checkDocumentation(selection.project, findings)
  checkResidue(selection, findings)
  const blockers = findings.filter(({ severity }) => severity === 'blocker').length
  const status = blockers ? 'blocked' : 'review-pending'
  return {
    schema: 1,
    project: selection.project,
    profile: selection.profile,
    specRoot: selection.specRoot,
    status,
    staticChecksPassed: blockers === 0,
    summary: {
      specs: sources.length,
      parsed: inspected.filter(({ parsed }) => parsed).length,
      declarations: inspected.reduce((sum, spec) => sum + spec.cases, 0),
      identifiedCases: cases.length,
      blockers,
      warnings: findings.filter(({ severity }) => severity === 'warning').length,
      reviews: findings.filter(({ severity }) => severity === 'review').length,
    },
    findings: findings.sort(order),
    pendingReviews: PENDING_REVIEWS,
  }
}
