import { RISKS } from '../../risk/families.js'
import type { MaintenanceItem } from '../reports.js'
import { compareText } from '../view.js'
import { caseContext, exists } from './case-context.js'
import {
  casesById,
  mergeCases,
  mergeSeeds,
  operationSeed,
  type ReachedCase,
  type Seed,
  type Signal,
  sorted,
  type Suite,
} from './suite.js'

/** Operations that depend on this one, directly or through other operations. */
function dependents(suite: Suite, id: string) {
  const found = new Set([id])
  for (const current of found)
    for (const operation of suite.context.operations)
      if (operation.dependsOn.includes(current)) found.add(operation.id)
  found.delete(id)
  return sorted(found)
}

function dependentCases(suite: Suite, id: string): ReachedCase[] {
  return dependents(suite, id)
    .flatMap((other) => operationSeed(suite, other).cases)
    .map((item) => ({ ...item, reach: 'transitive' }))
}

/** All cases of the domains of the known rules, or the whole inventory when none is known. */
function widenedCases(suite: Suite, rules: string[]): ReachedCase[] {
  const { catalog, requirements, inventory } = suite.context
  const domains = new Set(rules.flatMap((code) => suite.domains.get(code) ?? []))
  const family = catalog.rules.filter((rule) => domains.has(rule.domain))
  const codes = new Set(family.map(({ code }) => code))
  const ids = [
    ...family.flatMap((rule) => rule.cases.map(({ id }) => id)),
    ...[...requirements.requirements, ...requirements.transitions]
      .filter((item) => codes.has(item.rule))
      .map((item) => item.case),
  ]
  const found = casesById(suite, ids, 'transitive')
  if (found.length) return found
  const all = inventory.cases.map(({ id }) => id)
  return casesById(suite, all, 'transitive')
}

function rulesOf(suite: Suite, codes: string[]) {
  return codes.flatMap((code) => {
    const rule = suite.context.catalog.rules.find((item) => item.code === code)
    if (!rule) return []
    const { revision, path, title } = rule.source
    return [{ code, revision, title: rule.title ?? rule.name, source: path ?? title }]
  })
}

/** Cited case IDs that the inventory cannot locate. */
function lostCaseQuestions(suite: Suite, requirementIds: string[]) {
  const known = new Set(suite.context.inventory.cases.map(({ id }) => id))
  const missing = suite.context.requirements.requirements
    .filter((item) => requirementIds.includes(item.id) && !known.has(item.case))
    .map((item) => item.case)
  return sorted(missing).map((id) => 'O caso ' + id + ' não foi localizado no inventário.')
}

function contextFiles(seed: Seed, rules: string[], suite: Suite) {
  const sources = suite.context.catalog.rules
    .filter((rule) => rules.includes(rule.code))
    .flatMap((rule) => rule.source.path ?? [])
    .filter((path) => exists(suite, path))
  return sorted([...seed.cases.map(({ spec }) => spec), ...seed.files, ...sources])
}

type Derived = ReturnType<typeof caseContext>

function notesOf(
  suite: Suite,
  signals: Signal[],
  { seed, cases }: { seed: Seed; cases: ReachedCase[] },
  derived: Derived,
) {
  const [first] = signals
  const declared = suite.context.operations.find((item) => item.id === first?.item.operation)
  const doubts = signals.flatMap((signal) => signal.doubts)
  const addition = !cases.length && signals.every((signal) => signal.risk === 'low')
  return {
    certainty: doubts.length ? ('ambiguous' as const) : ('confirmed' as const),
    exceptions: sorted([...(declared?.exceptions ?? []), ...derived.exceptions]),
    questions: sorted([
      ...doubts,
      ...signals.flatMap((signal) => signal.questions),
      ...(declared?.uncertainties ?? []),
      ...derived.questions,
      ...lostCaseQuestions(suite, seed.requirements),
      ...(addition ? ['Nenhum caso está ligado a esta adição. Ela precisa de uma regra?'] : []),
      ...(doubts.length
        ? [
            'O escopo foi ampliado. "context" lista só os arquivos ligados diretamente; veja "cases" para o restante.',
          ]
        : []),
    ]),
    declaredRisk: declared?.risk,
  }
}

function itemOf(suite: Suite, id: string, signals: Signal[]): Omit<MaintenanceItem, 'position'> {
  const operation = signals[0]?.item.operation ?? null
  const seed = mergeSeeds(signals)
  const derived = caseContext(suite, signals)
  const upstream = [...(operation === null ? [] : [operation]), ...derived.dependencies]
  const known = mergeCases([
    ...seed.cases,
    ...upstream.flatMap((other) => dependentCases(suite, other)),
  ])
  const notes = notesOf(suite, signals, { seed, cases: known }, derived)
  const { certainty, exceptions, questions, declaredRisk } = notes
  const rules = sorted([...seed.rules, ...derived.rules])
  const cases =
    certainty === 'ambiguous' ? mergeCases([...known, ...widenedCases(suite, seed.rules)]) : known
  const levels = [...signals.map((signal) => signal.risk), declaredRisk ?? 'low']
  const risk = RISKS[Math.max(...levels.map((level) => RISKS.indexOf(level)))] ?? 'high'
  const direct = certainty === 'ambiguous' ? seed : { ...seed, cases: known }
  return {
    id,
    risk,
    certainty,
    changes: sorted(signals.map((signal) => signal.detail)),
    operation,
    rules: rulesOf(suite, rules),
    requirements: sorted([...seed.requirements, ...derived.requirements]),
    cases,
    files: seed.files,
    exceptions,
    questions,
    context: contextFiles(direct, rules, suite),
  }
}

type Draft = ReturnType<typeof itemOf>

function order(left: Draft, right: Draft) {
  return (
    RISKS.indexOf(right.risk) - RISKS.indexOf(left.risk) ||
    Number(right.certainty === 'ambiguous') - Number(left.certainty === 'ambiguous') ||
    right.cases.length - left.cases.length ||
    compareText(left.id, right.id)
  )
}

/** Merge the changes of each target and order the work deterministically. */
export function buildQueue(suite: Suite, signals: Signal[]): MaintenanceItem[] {
  const groups = new Map<string, Signal[]>()
  for (const signal of signals) {
    const group = groups.get(signal.item.id) ?? []
    group.push(signal)
    groups.set(signal.item.id, group)
  }
  return [...groups]
    .map(([id, group]) => itemOf(suite, id, group))
    .sort(order)
    .map((item, index) => ({ position: index + 1, ...item }))
}
