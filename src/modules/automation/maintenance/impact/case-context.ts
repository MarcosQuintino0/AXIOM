import { safeEntry } from '../../toolkit/files.js'
import { casesReaching, operationsOfRule, type Signal, sorted, type Suite } from './suite.js'

/** Whether the path is a regular file of the suite; linked or forbidden paths count as absent. */
export function exists(suite: Suite, file: string) {
  try {
    return safeEntry(suite.context.inventory.selection.project, file)?.isFile() === true
  } catch (error) {
    if (!(error instanceof Error)) throw error
    return false
  }
}

/** Codes of the rules whose source is the file. The catalog already keeps the anchor apart. */
export function sourcedRules(suite: Suite, file: string) {
  const { rules } = suite.context.catalog
  return sorted(rules.filter(({ source }) => source.path === file).map(({ code }) => code))
}

/** Requirements and transitions, read only for their links. */
function proofsOf(suite: Suite) {
  const { requirements, transitions } = suite.context.requirements
  return [...requirements, ...transitions]
}

/** Rules and requirements that name one case. */
function linksOfCase(suite: Suite, id: string) {
  const proofs = proofsOf(suite).filter((item) => item.case === id)
  const listed = suite.context.catalog.rules.filter((rule) =>
    rule.cases.some((item) => item.id === id),
  )
  return {
    id,
    requirements: proofs.map((item) => item.id),
    rules: sorted([...listed.map((rule) => rule.code), ...proofs.map((item) => item.rule)]),
  }
}

type CaseLinks = ReturnType<typeof linksOfCase>

/** Operations that the case proves or covers, falling back to the only operation of its rules. */
function operationsOfCase(suite: Suite, { id, rules }: CaseLinks) {
  const { requirements, operations } = suite.context
  const declared = sorted([
    ...requirements.requirements.filter((item) => item.case === id).map((item) => item.operation),
    ...operations
      .filter((item) => item.covered.some(({ cases }) => cases.includes(id)))
      .map((item) => item.id),
  ])
  if (declared.length) return { ids: declared, questions: [] }
  const candidates = sorted(rules.flatMap((code) => operationsOfRule(suite, code)))
  if (candidates.length < 2) return { ids: candidates, questions: [] }
  const question = 'O caso ' + id + ' pertence a qual operação: ' + candidates.join(', ') + '?'
  return { ids: [], questions: [question] }
}

function ruleQuestions(suite: Suite, codes: string[]) {
  return suite.context.catalog.rules
    .filter((rule) => codes.includes(rule.code))
    .flatMap(({ code, pending, gap }) =>
      [pending, gap].flatMap((text) => (text ? [code + ': ' + text] : [])),
    )
}

function unlinkedQuestions(links: CaseLinks[]) {
  const ids = links
    .filter((item) => !item.rules.length && !item.requirements.length)
    .map((item) => item.id)
  return ids.length
    ? ['Que regra cobre os casos sem regra nem requisito: ' + ids.join(', ') + '?']
    : []
}

function operationNotes(suite: Suite, ids: string[]) {
  const linked = suite.context.operations.filter((item) => ids.includes(item.id))
  return {
    exceptions: linked.flatMap((item) => item.exceptions),
    uncertainties: linked.flatMap((item) => item.uncertainties),
  }
}

/**
 * What the cases reached by the changed files of one item already declare. It only describes the
 * card: it never adds cases, except through `dependencies`, the operations of rules sourced by a
 * changed file.
 */
export function caseContext(suite: Suite, signals: Signal[]) {
  const files = signals.filter((signal) => signal.origin === 'file').map((signal) => signal.subject)
  const reached = sorted(files.flatMap((file) => casesReaching(suite, file).map(({ id }) => id)))
  const links = reached.map((id) => linksOfCase(suite, id))
  const rules = sorted(links.flatMap((item) => item.rules))
  const owners = links.map((item) => operationsOfCase(suite, item))
  const sourced = files.flatMap((file) => sourcedRules(suite, file))
  const dependencies = sorted(sourced.flatMap((code) => operationsOfRule(suite, code)))
  const notes = operationNotes(suite, [...owners.flatMap((item) => item.ids), ...dependencies])
  const shown = files.length ? [...rules, ...signals.flatMap((signal) => signal.rules)] : []
  return {
    rules,
    requirements: sorted(links.flatMap((item) => item.requirements)),
    exceptions: notes.exceptions,
    questions: [
      ...owners.flatMap((item) => item.questions),
      ...notes.uncertainties,
      ...ruleQuestions(suite, shown),
      ...unlinkedQuestions(links),
    ],
    dependencies,
  }
}
