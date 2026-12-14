import { safeLabel } from '../context/safety.js'
import {
  type AssertionOutcome,
  type CoverageCounts,
  type CoverageGap,
  type CoverageLedger,
  type ExperimentResult,
  isPriority,
  isRecord,
  type RunRecord,
} from '../contracts/planning.js'
import { requireThat as check } from '../core/shared/assertions.js'
import { now } from '../core/shared/clock.js'
import { digest } from '../core/shared/hash.js'
import type { RunContext } from '../core/types.js'
import { inspectPending, interruptedChecks } from '../tools/browser.js'
import { combinations } from './combinations.js'
import { assertionGaps, checksBehavior, verified } from './investigation.js'
import { schedule } from './planning.js'
import { conditionKey, scenarioSignature } from './scenario.js'

type CoverageContext = Pick<RunContext, 'state' | 'mission' | 'dir'>
type RankedGap = CoverageGap & { rank: number }

const priority = { high: 3, medium: 2, low: 1 }
const collections = ['rules', 'hypotheses', 'decisions', 'links'] as const
const newMap = (): CoverageLedger => ({
  schema: 1,
  rules: [],
  hypotheses: [],
  decisions: [],
  links: [],
  reviews: [],
})

function label(value: unknown, field: string, max = 500) {
  const result = safeLabel(value, max).trim()
  check(result, 'Informe ' + field)
  return result
}

function choice<const T extends string>(value: unknown, options: readonly T[], field: string): T {
  const selected = options.find((option) => option === value)
  check(selected !== undefined, field + ' inválido')
  return selected
}

function ids(list: unknown, records: readonly { id: string }[], field: string): string[] {
  check(
    Array.isArray(list) &&
      list.length <= 30 &&
      list.every(
        (id): id is string => typeof id === 'string' && records.some((record) => record.id === id),
      ),
    field + ' contém referência inválida',
  )
  return [...new Set(list)]
}

function record<T extends { id: string; at: string }>(
  list: T[],
  prefix: string,
  build: (entry: { id: string; at: string }) => NoInfer<T>,
) {
  const id = prefix + (list.length + 1)
  list.push(build({ id, at: now() }))
  return id
}

function runEvidence(ctx: CoverageContext, run: RunRecord) {
  const plan = verified(ctx.dir, run, 'plan')
  const result: ExperimentResult = run.resultHash
    ? verified(ctx.dir, run, 'result')
    : { status: 'interrupted' }
  const reached = new Map<number, AssertionOutcome>(
    (result.observations ?? []).filter((o) => o.action === 'assert').map((o) => [o.step, 'passed']),
  )
  if (result.status === 'failed' && result.error?.action === 'assert')
    reached.set(result.error.step, 'failed')
  const checked = new Map(
    [...reached].filter(
      ([step, outcome]) =>
        !run.incompleteNetwork &&
        checksBehavior(plan, step) &&
        (outcome === 'failed'
          ? Boolean(run.failureKey)
          : result.status === 'passed' || Boolean(run.failureKey)),
    ),
  )
  const unchecked: number[] = assertionGaps(plan, result).uncheckedAssertions ?? []
  return {
    run,
    plan,
    result,
    checked,
    reached,
    signature: digest(JSON.stringify(plan.steps)),
    unchecked,
  }
}

function entries(
  input: Record<string, unknown>,
  key: (typeof collections)[number],
): Record<string, unknown>[] {
  if (!Object.hasOwn(input, key)) return []
  const list = input[key]
  check(
    Array.isArray(list) && list.length <= 30 && list.every(isRecord),
    key + ' deve conter até 30 registros',
  )
  return list
}

function addEntries(
  ctx: CoverageContext,
  ledger: CoverageLedger,
  input: Record<(typeof collections)[number], Record<string, unknown>[]>,
  getEvidence: ReturnType<typeof evidenceReader>,
) {
  const added: Record<(typeof collections)[number], string[]> = {
    rules: [],
    hypotheses: [],
    decisions: [],
    links: [],
  }
  for (const item of input.rules) {
    const status = choice(item.status ?? 'candidate', ['candidate', 'approved'], 'Status da regra')
    const priority = item.priority ?? 'medium'
    check(isPriority(priority), 'Prioridade da regra inválido')
    added.rules.push(
      record(ledger.rules, 'C', (entry) => ({
        ...entry,
        statement: label(item.statement, 'enunciado da regra'),
        source: label(item.source, 'fonte da regra'),
        priority,
        status,
        ...(status === 'approved' ? { reason: label(item.reason, 'motivo da aprovação') } : {}),
      })),
    )
  }
  for (const item of input.hypotheses) {
    const prior = item.run === undefined ? null : getEvidence(item.run)
    const rules = ids(item.rules ?? [], ledger.rules, 'rules')
    const risks = ids(item.risks ?? prior?.run.risks ?? [], ctx.state.candidates ?? [], 'risks')
    check(rules.length || risks.length, 'Vincule a hipótese a uma regra ou risco')
    added.hypotheses.push(
      record(ledger.hypotheses, 'Q', (entry) => ({
        ...entry,
        statement: label(item.statement ?? prior?.plan.hypothesis, 'hipótese'),
        alternative: label(item.alternative ?? prior?.plan.alternative, 'explicação alternativa'),
        discriminator: label(
          item.discriminator,
          'resultado que distingue a hipótese da alternativa',
        ),
        rules,
        risks,
        ...(prior ? { fromRun: prior.run.id } : {}),
      })),
    )
  }
  for (const item of input.links) {
    const hypothesis = ledger.hypotheses.find((h) => h.id === item.hypothesis)
    const rule = item.rule
    check(
      hypothesis && typeof rule === 'string' && hypothesis.rules.includes(rule),
      'Vincule uma regra registrada na hipótese',
    )
    const evidence = getEvidence(item.run)
    const role = choice(item.role, ['control', 'challenge', 'confirmation'], 'Papel do experimento')
    const assertions = item.assertions ?? []
    check(
      Array.isArray(assertions) &&
        assertions.length <= 30 &&
        assertions.every(
          (step): step is number =>
            typeof step === 'number' &&
            Number.isSafeInteger(step) &&
            evidence.plan.steps[step - 1]?.action === 'assert',
        ),
      'Referencie passos de asserção no plano',
    )
    check(
      !ledger.links.some(
        (link) =>
          link.hypothesis === item.hypothesis &&
          link.rule === item.rule &&
          link.run === item.run &&
          link.role === role,
      ),
      'Vínculo já registrado',
    )
    added.links.push(
      record(ledger.links, 'L', (entry) => ({
        ...entry,
        hypothesis: hypothesis.id,
        rule,
        run: evidence.run.id,
        role,
        assertions: [...new Set(assertions)].sort((a, b) => a - b),
        condition: label(item.condition, 'condição que o experimento cobre', 220),
      })),
    )
  }
  const subjects = [
    ...ledger.rules,
    ...ledger.hypotheses,
    ...(ctx.state.candidates ?? []),
    ...ctx.state.runs,
  ]
  for (const item of input.decisions) {
    const [subject] = ids([item.subject], subjects, 'subject')
    check(subject !== undefined, 'subject contém referência inválida')
    const action = choice(
      item.action,
      ['approve', 'prioritize', 'defer', 'discard', 'resume'],
      'Decisão',
    )
    if (action === 'approve')
      check(
        ledger.rules.some((rule) => rule.id === subject),
        'Aprovação exige uma regra',
      )
    const [review] = ids(item.review === undefined ? [] : [item.review], ledger.reviews, 'review')
    const considered = ids(item.considered ?? [], subjects, 'considered')
    added.decisions.push(
      record(ledger.decisions, 'D', (entry) => ({
        ...entry,
        subject,
        action,
        considered,
        reason: label(item.reason, 'motivo da decisão'),
        ...(review ? { review } : {}),
      })),
    )
  }
  return added
}

function evidenceReader(ctx: CoverageContext) {
  const cache = new Map<string, ReturnType<typeof runEvidence>>()
  return (id: unknown) => {
    const runs: RunRecord[] = ctx.state.runs
    const run = runs.find((entry) => entry.id === id)
    check(run?.planHash, 'Experimento ausente do registro: ' + String(id))
    const evidence = cache.get(run.id) ?? runEvidence(ctx, run)
    cache.set(run.id, evidence)
    return evidence
  }
}

function snapshot(ledger: CoverageLedger, getEvidence: ReturnType<typeof evidenceReader>) {
  const signatures = new Map<string, string>()
  const links = ledger.links.map((link) => {
    const evidence = getEvidence(link.run)
    const reached = link.assertions.filter((step) => evidence.reached.has(step))
    const checked = link.assertions.flatMap((step) => {
      const outcome = evidence.checked.get(step)
      return outcome ? [{ step, outcome }] : []
    })
    if (checked.length) {
      const lastCheck = Math.max(...checked.map((assertion) => assertion.step))
      signatures.set(link.id, scenarioSignature(evidence.plan.steps, lastCheck))
    }
    return {
      ...link,
      status: evidence.result.status,
      reached,
      checked,
      unchecked: link.assertions.filter((step) => !reached.includes(step)),
    }
  })
  const contrast = new Set(
    ledger.hypotheses.flatMap((hypothesis) =>
      hypothesis.rules
        .filter((rule) => {
          const verified = links.filter(
            (link) =>
              link.hypothesis === hypothesis.id && link.rule === rule && link.checked.length,
          )
          const controls = verified.filter(
            (link) =>
              link.role === 'control' &&
              link.checked.length === link.assertions.length &&
              link.checked.every((assertion) => assertion.outcome === 'passed'),
          )
          return controls.some((control) =>
            verified.some(
              (challenge) =>
                challenge.role === 'challenge' &&
                control.run !== challenge.run &&
                conditionKey(control.condition) !== conditionKey(challenge.condition) &&
                signatures.get(control.id) !== signatures.get(challenge.id),
            ),
          )
        })
        .map((rule) => hypothesis.id + '/' + rule),
    ),
  )
  const rules = ledger.rules.map((rule) => {
    const approved =
      rule.status === 'approved' ||
      ledger.decisions.some((d) => d.subject === rule.id && d.action === 'approve')
    const planned = ledger.hypotheses.some((hypothesis) => hypothesis.rules.includes(rule.id))
    const attempts = links.filter((link) => link.rule === rule.id)
    const checked = approved && attempts.some((link) => link.checked.length)
    return {
      id: rule.id,
      approved,
      planned,
      attempted: attempts.length > 0,
      verified: checked,
      divergent:
        checked && attempts.some((link) => link.checked.some((a) => a.outcome === 'failed')),
      contrasted:
        approved &&
        ledger.hypotheses.some((hypothesis) => contrast.has(hypothesis.id + '/' + rule.id)),
    }
  })
  const counts: CoverageCounts = {
    cataloged: rules.length,
    hypotheses: ledger.hypotheses.length,
    decisions: ledger.decisions.length,
    links: links.length,
    reviews: ledger.reviews.length,
    approved: 0,
    planned: 0,
    attempted: 0,
    verified: 0,
    divergent: 0,
    contrasted: 0,
  }
  for (const stage of [
    'approved',
    'planned',
    'attempted',
    'verified',
    'divergent',
    'contrasted',
  ] as const) {
    counts[stage] = rules.filter((rule) => rule[stage]).length
  }
  return { rules, links, counts, contrast }
}

/** Return coverage totals derived from sealed evidence and the ledger. */
export function coverageCounts(ctx: CoverageContext) {
  return snapshot(ctx.state.coverage ?? newMap(), evidenceReader(ctx)).counts
}

/** Read or update the session's coverage map, or calculate matrix coverage. */
export function coverageMap(ctx: CoverageContext, input: unknown) {
  if (isRecord(input) && Object.hasOwn(input, 'matrix')) {
    check(
      Object.keys(input).length === 1,
      'Consulte a matriz separadamente do registro de evidências',
    )
    return combinations(input.matrix)
  }
  check(
    isRecord(input) &&
      Object.keys(input).every((key) => collections.some((collection) => collection === key)),
    'Informe rules, hypotheses, decisions ou links',
  )
  const editing = Object.keys(input).length > 0
  if (editing) check(!ctx.state.closed, 'Sessão encerrada')
  const ledger = structuredClone(ctx.state.coverage ?? newMap())
  const changes = {
    rules: entries(input, 'rules'),
    hypotheses: entries(input, 'hypotheses'),
    decisions: entries(input, 'decisions'),
    links: entries(input, 'links'),
  }
  const getEvidence = evidenceReader(ctx)
  const added = addEntries(ctx, ledger, changes, getEvidence)
  const view = snapshot(ledger, getEvidence)
  if (editing) {
    ctx.state.coverage = ledger
    return { added, counts: view.counts }
  }
  return { ...ledger, links: view.links, stages: view.rules, counts: view.counts }
}

/** Record and prioritize gaps in the current functional evidence. */
export function critic(
  ctx: CoverageContext,
  {
    automatic = false,
    scheduled,
  }: { automatic?: boolean; scheduled?: ReturnType<typeof schedule> } = {},
) {
  const ledger = structuredClone(ctx.state.coverage ?? newMap())
  const getEvidence = evidenceReader(ctx)
  const view = snapshot(ledger, getEvidence)
  const { cases, left, omitted, flows } = scheduled ?? schedule(ctx)
  const gaps: RankedGap[] = []
  function flag(
    kind: string,
    subject: string,
    rank: number,
    next: string,
    fields: Partial<Omit<CoverageGap, 'kind' | 'subject' | 'next' | 'postponed' | 'decision'>> = {},
  ) {
    const decision = ledger.decisions.findLast(
      (item) => item.subject === subject && item.action !== 'approve' && !item.appliedTo,
    )
    const postponed = decision?.action === 'defer' || decision?.action === 'discard'
    const repeats = automatic
      ? ledger.reviews.filter(
          (r) =>
            r.automatic &&
            r.next?.kind === kind &&
            r.next.subject === subject &&
            r.throughRun !== ctx.state.runs.at(-1)?.id,
        ).length
      : 0
    gaps.push({
      kind,
      subject,
      next,
      ...fields,
      ...(decision ? { decision: decision.id } : {}),
      rank:
        rank -
        Math.min(repeats * 8, 24) +
        (postponed ? -100 : decision?.action === 'prioritize' ? 15 : 0),
      postponed,
    })
  }
  if (!ledger.rules.length && !flows)
    flag(
      'no-rules',
      'map',
      automatic ? 4 : 45,
      'Registre uma expectativa verificável e sua fonte para a próxima área de maior impacto.',
    )
  if (flows?.next) {
    const probe = flows.next
    flag('effect-gap', probe.risk, 46, probe.reason, { probe })
  }
  for (const risk of cases) {
    const rank = priority[risk.priority] * 10
    if (!risk.runs.length)
      flag(
        'untested-risk',
        risk.id,
        rank + 14,
        'Teste a condição de maior impacto com controle válido e uma variação que possa contrariar a expectativa.',
        { title: risk.title },
      )
    else if (['observed', 'blocked'].includes(risk.status))
      flag(
        'unchecked-risk',
        risk.id,
        rank + 12,
        'Confirme a precondição e acrescente uma asserção sobre o efeito observável, por outra via autorizada se necessário.',
        { runs: risk.runs },
      )
    else if (
      risk.status === 'checked' &&
      !risk.flow &&
      !view.links.some((l) => risk.runs.includes(l.run) && l.checked.length)
    ) {
      const samples = new Set(
        (risk.evidence ?? []).map(({ run, step }) =>
          scenarioSignature(getEvidence(run).plan.steps, step),
        ),
      )
      if (samples.size === 1)
        flag(
          'single-path',
          risk.id,
          rank + 8,
          'Só uma preparação observada. Escolha outra entrada válida que passe por um ramo diferente e confira a mesma regra.',
          { title: risk.title },
        )
    }
  }
  for (const [index, rule] of ledger.rules.entries()) {
    const stage = view.rules[index]
    if (!stage) continue
    const rank = priority[rule.priority] * 10
    if (!stage.approved)
      flag(
        'unapproved-rule',
        rule.id,
        rank + 10,
        'Localize a fonte aplicável à versão ou demonstre por que a propriedade precisa valer.',
      )
    if (!stage.planned)
      flag(
        'unplanned-rule',
        rule.id,
        rank + 8,
        'Formule uma hipótese, uma explicação alternativa e a observação que distinguiria as duas.',
      )
    else if (!stage.attempted)
      flag(
        'untried-rule',
        rule.id,
        rank + 12,
        'Amostre uma classe de entrada ou estado de alto impacto e registre o vínculo do experimento.',
      )
    else if (!stage.verified && stage.approved)
      flag(
        'unchecked-rule',
        rule.id,
        rank + 9,
        'Associe a regra ao passo que verifica o efeito da operação em uma observação do produto.',
      )
  }
  for (const hypothesis of ledger.hypotheses) {
    for (const rule of hypothesis.rules) {
      const attempts = view.links.filter(
        (link) => link.hypothesis === hypothesis.id && link.rule === rule,
      )
      const rulePriority = ledger.rules.find((item) => item.id === rule)?.priority ?? 'medium'
      const rank = priority[rulePriority] * 10
      if (!attempts.length && view.rules.find((item) => item.id === rule)?.attempted) {
        flag(
          'untried-hypothesis',
          hypothesis.id,
          rank + 7,
          'Execute a observação que distingue a hipótese da alternativa.',
          { rule, discriminator: hypothesis.discriminator },
        )
      }
      if (
        attempts.some((link) => link.checked.length) &&
        !view.contrast.has(hypothesis.id + '/' + rule)
      ) {
        flag(
          'missing-contrast',
          hypothesis.id,
          rank + 6,
          'Complete o par com um controle válido e um plano distinto que varie a condição discriminante.',
          {
            rule,
            discriminator: hypothesis.discriminator,
            runs: [...new Set(attempts.map((link) => link.run))],
          },
        )
      }
    }
  }
  const divergent = new Set<string>()
  const reachedByPlan = new Map<string, Set<number>>()
  const runs: RunRecord[] = ctx.state.runs
  for (const run of runs) {
    const evidence = getEvidence(run.id)
    const checked = reachedByPlan.get(evidence.signature) ?? new Set()
    for (const step of evidence.checked.keys()) checked.add(step)
    reachedByPlan.set(evidence.signature, checked)
  }
  for (const run of runs) {
    const evidence = getEvidence(run.id)
    const rank = Math.max(
      10,
      ...cases
        .filter((risk) => run.risks?.includes(risk.id))
        .map((risk) => priority[risk.priority] * 10),
    )
    const pending = evidence.unchecked.filter(
      (step) => !reachedByPlan.get(evidence.signature)?.has(step),
    )
    if (pending.length) {
      const offline = inspectPending(evidence.plan, evidence.result).filter((row) =>
        pending.includes(row.step),
      )
      const hints = interruptedChecks(evidence.plan, evidence.result).filter((row) =>
        pending.includes(row.step),
      )
      const signals = [...offline.filter((row) => !row.pass), ...hints].map((row) => row.step)
      flag(
        'unreached-assertions',
        run.id,
        rank + (signals.length ? 18 : 10),
        signals.length
          ? 'Confira digest e isole a divergência em um novo plano com controle.'
          : 'Retome os passos em um plano independente que preserve as precondições.',
        { assertions: pending, ...(signals.length ? { signals } : {}) },
      )
    }
    if (['error', 'interrupted'].includes(run.status) || run.incompleteNetwork)
      flag(
        'blocked-experiment',
        run.id,
        rank + 8,
        'Identifique a etapa técnica que impediu a verificação antes de variar o comportamento do produto.',
      )
    const mappedEffect = run.probes?.some((probe) => ['passed', 'failed'].includes(probe.outcome))
    if (
      run.checked &&
      !mappedEffect &&
      !view.links.some((link) => link.run === run.id && link.checked.length)
    )
      flag(
        'unmapped-experiment',
        run.id,
        automatic ? 3 : rank + 5,
        'Consulte digest e vincule os passos pertinentes à regra e à hipótese já registradas.',
      )
    if (run.failureKey && !divergent.has(run.failureKey)) {
      divergent.add(run.failureKey)
      const matchingRuns = runs
        .filter((other) => other.failureKey === run.failureKey)
        .map((other) => other.id)
      if (matchingRuns.length > 1)
        flag(
          'repeated-divergence',
          run.id,
          rank + 5,
          'Confira a regra e a alternativa por uma observação independente antes de encaminhar a evidência.',
          { runs: matchingRuns },
        )
      else
        flag(
          'divergence-to-isolate',
          run.id,
          rank + 15,
          'Isole a condição mínima, tente refutar a explicação alternativa e avalie um replay seguro.',
          { runs: matchingRuns },
        )
    }
  }
  if (omitted?.criteria || omitted?.impact)
    flag(
      'omitted-risks',
      'plan',
      42,
      'Revise os critérios ou riscos de impacto omitidos na fila automática e registre os que se aplicam.',
      { omitted },
    )
  const totals = Object.fromEntries(
    [...new Set(gaps.map((item) => item.kind))].map((kind) => [
      kind,
      gaps.filter((item) => item.kind === kind).length,
    ]),
  )
  const priorities = gaps
    .sort((a, b) => b.rank - a.rank)
    .slice(0, 8)
    .map(({ rank: _rank, ...item }) => item)
  const next = left.stop
    ? null
    : (priorities.find(
        (item) =>
          !item.postponed &&
          (!automatic || !['no-rules', 'unmapped-experiment'].includes(item.kind)),
      ) ?? null)
  record(ledger.reviews, 'V', (entry) => ({
    ...entry,
    ...(automatic ? { automatic: true } : {}),
    budget: left,
    counts: view.counts,
    totals,
    priorities,
    next,
    remainingGaps: gaps.length - priorities.length,
    throughRun: ctx.state.runs.at(-1)?.id ?? null,
    throughDecision: ledger.decisions.at(-1)?.id ?? null,
  }))
  ctx.state.coverage = ledger
  const review = ledger.reviews.at(-1)
  check(review, 'Revisão ausente do registro')
  if (ctx.mission.output !== 'compact') return review
  // Keep the full audit trail in map. Repeated recommendations should not
  // consume the same context on every pass through a short investigation.
  return {
    ...review,
    priorities: review.priorities.map(
      ({ kind, subject, assertions, signals, rule, postponed }) => ({
        kind,
        subject,
        assertions,
        signals,
        rule,
        postponed: postponed || undefined,
      }),
    ),
  }
}
