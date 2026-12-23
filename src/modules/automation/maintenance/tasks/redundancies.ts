import type { MaintenanceContext, Requirement } from '../model.js'
import { compareText, viewRequirement } from '../view.js'
import { fitting } from './budgets.js'
import { type CaseFacts, caseFacts } from './case-facts.js'
import { type Containment, containments, type Shared, sharedProofs } from './overlaps.js'

const MAX_CANDIDATES = 200
const MAX_NAMES = 20
const MAX_COMPARISONS = 500_000

const CHECKS = {
  always: 'Leia os testes e compare preparação, massa, ação, verificações extras e limpeza.',
  'protected-or-critical':
    'Há prova protegida ou crítica: peça a decisão de um revisor independente.',
  'only-case-of-rule': 'Um caso é o único de uma regra: defina quem passa a cobri-la.',
  'different-operation': 'Os casos usam operações diferentes: confira cada uma separadamente.',
  'transition-present': 'Há sequência de estados: confira se o outro caso percorre a mesma ordem.',
  'no-current-proof': 'Falta prova na execução atual: rode os casos antes de comparar.',
  'unrequired-comparisons':
    'Há comparações sem requisito: declare-as ou confirme que se repetem no outro caso.',
  'ambiguous-certainty':
    'A análise não é confiável para algum caso (spec, imports, exclusão ou revisão da execução).',
} as const

type Blocker = Exclude<keyof typeof CHECKS, 'always'>

/** `removable` are the cases that someone might drop; `all` includes the cases that would stay. */
function blockersOf(removable: CaseFacts[], all: CaseFacts[]): Blocker[] {
  const operations = new Set(all.map(({ operations }) => JSON.stringify(operations)))
  const found: [Blocker, boolean][] = [
    ['protected-or-critical', removable.some((item) => item.protectedOrCritical)],
    ['only-case-of-rule', removable.some((item) => item.onlyCaseOfRule)],
    ['different-operation', operations.size > 1],
    ['transition-present', all.some((item) => item.transitions > 0)],
    ['no-current-proof', all.some((item) => !item.proven)],
    ['unrequired-comparisons', removable.some((item) => item.undeclared.length > 0)],
    ['ambiguous-certainty', all.some((item) => item.uncertain)],
  ]
  return found.flatMap(([code, present]) => (present ? [code] : []))
}

const CASE_ASPECTS = {
  spec: (item: CaseFacts) => item.specs,
  operation: (item: CaseFacts) => item.operations,
  reach: (item: CaseFacts) => item.reach,
  transitions: (item: CaseFacts) => item.transitions,
  'protected-or-critical': (item: CaseFacts) => item.protectedOrCritical,
  'undeclared-readings': (item: CaseFacts) => item.undeclared,
}

const PROOF_ASPECTS = {
  condition: (item: Requirement) => item.condition,
  family: (item: Requirement) => item.family,
  kind: (item: Requirement) => item.kind,
  step: (item: Requirement) => item.step,
  criterion: (item: Requirement) => item.criterion,
  times: (item: Requirement) => item.times,
  mandatory: (item: Requirement) => item.mandatory,
  protects: (item: Requirement) => item.protects ?? null,
  critical: (item: Requirement) => item.critical ?? false,
}

function differing<T>(items: T[], aspects: Record<string, (item: T) => unknown>) {
  return Object.entries(aspects)
    .filter(([, read]) => new Set(items.map((item) => JSON.stringify(read(item)))).size > 1)
    .map(([name]) => name)
}

/** Cases named in a candidate, with the exact total when not all names are listed. */
const named = (ids: string[]) => ({
  count: ids.length,
  names: fitting([...ids].sort(compareText).slice(0, MAX_NAMES)),
})

function factsOf(facts: Map<string, CaseFacts>, ids: string[]) {
  return ids.flatMap((id) => facts.get(id) ?? [])
}

function judged(removable: CaseFacts[], all: CaseFacts[], proofs: Requirement[]) {
  const blockers = blockersOf(removable, all)
  return {
    differs: [...new Set([...differing(all, CASE_ASPECTS), ...differing(proofs, PROOF_ASPECTS)])],
    blockers,
    checks: [CHECKS.always, ...blockers.map((code) => CHECKS[code])],
  }
}

/** Labels of what two or more cases prove. Never the expected value. */
function sharedCandidate(facts: Map<string, CaseFacts>, { cases, requirements }: Shared) {
  const all = factsOf(facts, cases)
  const [first] = requirements.map(viewRequirement)
  return {
    reason: 'same-proof-in-several-cases' as const,
    cases: named(cases),
    shared: first && {
      rule: first.rule,
      operation: first.operation,
      condition: first.condition,
      step: first.step,
      target: first.target,
      field: first.field,
      entity: first.entity,
      expectedType: first.expectedType,
    },
    requirements: named(requirements.map(({ id }) => id)),
    ...judged(all, all, requirements),
  }
}

function caseCandidate(
  facts: Map<string, CaseFacts>,
  reason: 'equal-case-proofs' | 'covered-case-proofs',
  { smaller, larger }: Containment,
) {
  const removable = factsOf(facts, smaller.cases)
  const coverers = larger.flatMap(({ cases }) => cases)
  // A bounded sample of the coverers is enough to raise blockers and differences.
  const sample = factsOf(facts, [...coverers].sort(compareText).slice(0, MAX_NAMES))
  const all = [...removable, ...sample]
  const proofs = all.flatMap((item) => item.requirements)
  return {
    reason,
    cases: named(smaller.cases),
    ...(coverers.length && { coveredBy: named(coverers) }),
    shared: { proofs: smaller.proofs.size },
    ...judged(removable, all, proofs),
  }
}

function capped<T>(kind: string, items: T[], build: (item: T) => unknown) {
  const cut = items.length - MAX_CANDIDATES
  return {
    total: items.length,
    listed: items.slice(0, MAX_CANDIDATES).map(build),
    omitted: cut > 0 ? [{ kind, count: cut, reason: 'list-budget' }] : [],
  }
}

const firstCase = ({ smaller }: Containment) => smaller.cases[0] ?? ''

/**
 * List candidates of redundant proofs. It only suggests what a person should compare: nothing is
 * removed and no action is recommended. No value or hash leaves this module.
 */
export function reportRedundancies(context: MaintenanceContext) {
  const facts = caseFacts(context)
  const found = containments(facts, MAX_COMPARISONS)
  const byName = (a: Containment, b: Containment) => compareText(firstCase(a), firstCase(b))
  const equal = found.equal.map((smaller) => ({ smaller, larger: [] })).sort(byName)
  const shared = capped('requirement-groups', sharedProofs(facts), (item) =>
    sharedCandidate(facts, item),
  )
  const same = capped('equal-cases', equal, (item) =>
    caseCandidate(facts, 'equal-case-proofs', item),
  )
  const covered = capped('covered-cases', found.contained.sort(byName), (item) =>
    caseCandidate(facts, 'covered-case-proofs', item),
  )
  const unknown = context.inventory.cases.map(({ id }) => id).filter((id) => !facts.has(id))
  const notCompared = found.skipped
    ? [{ kind: 'case-comparisons', count: found.skipped, reason: 'comparison-budget' }]
    : []
  return {
    schema: 1 as const,
    kind: 'automation-redundancies' as const,
    acceptance: 'not-granted' as const,
    action: 'none' as const,
    note: 'São candidatos para leitura humana. Requisitos parecidos não provam que os testes são iguais. Nada deve ser apagado por este relatório.',
    currentRun: context.current?.id ?? null,
    summary: { candidates: shared.total + same.total + covered.total },
    requirementGroups: shared.listed,
    equalCases: same.listed,
    coveredCases: covered.listed,
    unknownCases: {
      note: 'Casos sem requisito nem transição: não são redundância, o que provam é desconhecido.',
      ...named([...new Set(unknown)]),
    },
    omitted: [...shared.omitted, ...same.omitted, ...covered.omitted, ...notCompared],
  }
}
