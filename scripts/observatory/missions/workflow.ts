import {
  type ActionFact,
  type Mode,
  parseWorkflowFact,
  type PrepareFact,
  type RereadFact,
  type ResumeFact,
  type RunFact,
  type WorkflowFact,
} from './workflow-facts.js'

/**
 * Pure verifier of the engineering sequence behind the product entry
 * (docs/produto.md, ADR 0027, skills/qa-investigar). A bridge runs the real
 * CLI, records what happened as opaque facts and hands them over in order.
 * The verifier only checks sequence, binding and versions: it never reads the
 * product, never runs anything and never grades the investigation. It reports
 * the first impediment and stops there.
 *
 * Expected sequence for one mission:
 * - one `prepare` (the `product` call), which never counts as execution;
 * - one `manual` per origin listed by the workflow, each received once;
 * - `analysis`: nothing else, no `orient`, `run` or `close`;
 * - `execution`: `orient`, accepted `run`, `guidance` (guidance.review.next),
 *   (the plan may already include actions before review), then per transition `action`, `control` and `reread` of the same entity at
 *   the produced version, and one sealed `close`.
 * A `resume` may appear after `prepare` and must not charge again. Repeating a
 * fact with the same id and content is ignored; same id, other content diverges.
 */

/** Impediments grouped by phase: input, preparation, manuals, runs, transitions and close. */
export type WorkflowImpedimentCode =
  | 'malformed-fact'
  | 'divergent-fact'
  | 'mission-mismatch'
  | 'fact-after-close'
  | 'prepare-missing'
  | 'prepare-repeated'
  | 'prepared-claims-execution'
  | 'resume-charged'
  | 'manual-missing'
  | 'manual-unlisted'
  | 'manual-order'
  | 'manual-reopened'
  | 'analysis-executed'
  | 'orient-missing'
  | 'run-repeated'
  | 'run-refused'
  | 'run-unbound'
  | 'guidance-missing'
  | 'action-unbound'
  | 'version-regressed'
  | 'control-missing'
  | 'reread-missing'
  | 'entity-mismatch'
  | 'version-mismatch'
  | 'execution-missing'
  | 'transition-missing'
  | 'close-unsealed'
  | 'close-missing'

type WorkflowImpediment = {
  code: WorkflowImpedimentCode
  index: number
  fact: string | null
  detail: string
}

/**
 * Accepted transition, kept for the whole history. `controlled` turns true on
 * its control; `reread` holds the reread fact id once the version was observed.
 */
type WorkflowTransition = {
  run: string
  action: string
  entity: string
  version: number
  controlled: boolean
  reread: string | null
}

/** Sequence verdict only; it carries no quality judgment about the investigation. */
type WorkflowVerdict = {
  status: 'complete' | 'blocked'
  mission: string | null
  mode: Mode | null
  executed: boolean
  facts: number
  transitions: readonly WorkflowTransition[]
  impediment: WorkflowImpediment | null
}

type Failure = { code: WorkflowImpedimentCode; detail: string }
type State = {
  mission: string | null
  mode: Mode | null
  expected: string[]
  received: Set<string>
  oriented: boolean
  executed: boolean
  current: { run: string; guided: boolean } | null
  runs: Map<string, boolean>
  transitions: WorkflowTransition[]
  closed: boolean
}

type Admission =
  | { kind: 'new'; fact: WorkflowFact }
  | { kind: 'repeat' }
  | { kind: 'refused'; fact: string | null; failure: Failure }

function fail(code: WorkflowImpedimentCode, detail: string): Failure {
  return { code, detail }
}

/** Returns a failure unless the condition holds. */
function unless(holds: boolean, code: WorkflowImpedimentCode, detail: string): Failure | null {
  return holds ? null : fail(code, detail)
}

function admit(seen: Map<string, string>, value: unknown, index: number): Admission {
  const fact = parseWorkflowFact(value)
  if (fact === null) {
    const failure = fail('malformed-fact', `fact at ${index} is malformed`)
    return { kind: 'refused', fact: null, failure }
  }
  const content = JSON.stringify(fact)
  const previous = seen.get(fact.id)
  if (previous === content) {
    return { kind: 'repeat' }
  }
  if (previous !== undefined) {
    const failure = fail('divergent-fact', `fact ${fact.id} changed content`)
    return { kind: 'refused', fact: fact.id, failure }
  }
  seen.set(fact.id, content)
  return { kind: 'new', fact }
}

function precheck(state: State, fact: WorkflowFact): Failure | null {
  if (state.mission === null) {
    return unless(fact.kind === 'prepare', 'prepare-missing', `${fact.kind} before prepare`)
  }
  if (fact.mission !== state.mission) {
    return fail('mission-mismatch', `fact belongs to ${fact.mission}`)
  }
  return unless(!state.closed, 'fact-after-close', `${fact.kind} after close`)
}

function onPrepare(state: State, fact: PrepareFact): Failure | null {
  const problem =
    unless(state.mission === null, 'prepare-repeated', `mission ${fact.mission}`) ??
    unless(!fact.executionStarted, 'prepared-claims-execution', 'prepare started execution') ??
    unless(fact.manuals.length > 0, 'manual-missing', 'workflow lists no manual')
  if (problem !== null) {
    return problem
  }
  state.mission = fact.mission
  state.mode = fact.mode
  state.expected = [...new Set(fact.manuals)]
  return null
}

function onResume(fact: ResumeFact): Failure | null {
  return (
    unless(!fact.chargesAgain, 'resume-charged', 'resume reserved budget again') ??
    unless(!fact.executionStarted, 'prepared-claims-execution', 'resume reported executionStarted')
  )
}

function onManual(state: State, origin: string): Failure | null {
  const problem =
    unless(state.expected.includes(origin), 'manual-unlisted', `manual ${origin}`) ??
    unless(!state.received.has(origin), 'manual-reopened', `manual ${origin}`) ??
    unless(state.expected[state.received.size] === origin, 'manual-order', origin)
  state.received.add(origin)
  return problem
}

function missingManual(state: State): Failure | null {
  const origin = state.expected.find((item) => !state.received.has(item))
  return origin === undefined ? null : fail('manual-missing', `manual ${origin} was not received`)
}

function requireExecution(state: State, kind: string): Failure | null {
  return unless(state.mode !== 'analysis', 'analysis-executed', `${kind} in an analysis workflow`)
}

/** First unfinished step of the current run: guidance, then control and reread per transition. */
function openWork(state: State): Failure | null {
  if (state.current !== null && !state.current.guided) {
    return fail('guidance-missing', `run ${state.current.run} has no guidance read`)
  }
  const pending = state.transitions.find((item) => item.reread === null)
  const missing = pending?.controlled === true ? 'reread-missing' : 'control-missing'
  return pending === undefined ? null : fail(missing, `transition ${pending.action} is open`)
}

function onOrient(state: State): Failure | null {
  const problem = requireExecution(state, 'orient') ?? missingManual(state)
  state.oriented ||= problem === null
  return problem
}

function onRun(state: State, fact: RunFact): Failure | null {
  const problem =
    requireExecution(state, 'run') ??
    unless(state.oriented, 'orient-missing', 'run before orient') ??
    unless(!state.runs.has(fact.run), 'run-repeated', `run ${fact.run} was already submitted`) ??
    openWork(state)
  if (problem !== null) {
    return problem
  }
  state.runs.set(fact.run, fact.accepted)
  if (fact.accepted) {
    state.current = { run: fact.run, guided: false }
    state.executed = true
  }
  return null
}

function boundRun(state: State, run: string): Failure | null {
  return (
    unless(state.runs.get(run) !== false, 'run-refused', `run ${run} was refused`) ??
    unless(state.current?.run === run, 'run-unbound', `run ${run} is not the current run`)
  )
}

function onGuidance(state: State, run: string): Failure | null {
  const problem = boundRun(state, run)
  if (problem === null && state.current !== null) {
    state.current.guided = true
  }
  return problem
}

function registerTransition(state: State, fact: ActionFact, produced: number): Failure | null {
  const { id: action, entity, run } = fact
  const last = state.transitions.filter((item) => item.entity === entity).at(-1)
  const problem =
    unless(last?.reread !== null, 'reread-missing', `${entity} has a transition not reread`) ??
    unless(produced > (last?.version ?? -1), 'version-regressed', entity)
  if (problem === null) {
    const opened = { run, action, entity, version: produced, controlled: false }
    state.transitions.push({ ...opened, reread: null })
  }
  return problem
}

function openTransition(state: State, action: string): WorkflowTransition | undefined {
  return state.transitions.find((item) => item.action === action && item.reread === null)
}

function onAction(state: State, fact: ActionFact): Failure | null {
  const problem =
    boundRun(state, fact.run) ??
    unless(
      fact.insideRun || state.current?.guided === true,
      'guidance-missing',
      `action ${fact.id} before guidance`,
    )
  if (problem !== null || fact.version === null) {
    return problem
  }
  return registerTransition(state, fact, fact.version)
}

function onControl(state: State, action: string): Failure | null {
  const pending = openTransition(state, action)
  if (pending !== undefined) {
    pending.controlled = true
  }
  return unless(pending !== undefined, 'action-unbound', `no open transition ${action}`)
}

function rereadMismatch(pending: WorkflowTransition, fact: RereadFact): Failure | null {
  return (
    unless(pending.controlled, 'control-missing', `transition ${fact.action} has no control`) ??
    unless(pending.entity === fact.entity, 'entity-mismatch', `reread ${fact.entity}`) ??
    unless(pending.version === fact.version, 'version-mismatch', `observed ${fact.version}`)
  )
}

function onReread(state: State, fact: RereadFact): Failure | null {
  const pending = openTransition(state, fact.action)
  if (pending === undefined) {
    return fail('action-unbound', `no open transition ${fact.action}`)
  }
  const problem = rereadMismatch(pending, fact)
  pending.reread = problem === null ? fact.id : null
  return problem
}

function closeReadiness(state: State): Failure | null {
  return (
    requireExecution(state, 'close') ??
    unless(state.executed, 'execution-missing', 'no accepted run') ??
    openWork(state) ??
    unless(state.transitions.length > 0, 'transition-missing', 'no accepted transition')
  )
}

function onClose(state: State, sealed: boolean): Failure | null {
  const problem =
    closeReadiness(state) ?? unless(sealed, 'close-unsealed', 'close without sealed report')
  state.closed = problem === null
  return problem
}

function dispatch(state: State, fact: WorkflowFact): Failure | null {
  switch (fact.kind) {
    case 'prepare':
      return onPrepare(state, fact)
    case 'resume':
      return onResume(fact)
    case 'manual':
      return onManual(state, fact.origin)
    case 'orient':
      return onOrient(state)
    case 'run':
      return onRun(state, fact)
    case 'guidance':
      return onGuidance(state, fact.run)
    case 'action':
      return onAction(state, fact)
    case 'control':
      return onControl(state, fact.action)
    case 'reread':
      return onReread(state, fact)
    case 'close':
      return onClose(state, fact.sealed)
  }
}

function finish(state: State): Failure | null {
  const settled = state.mode === 'analysis' || state.closed
  const close = settled ? null : (closeReadiness(state) ?? fail('close-missing', 'no sealed close'))
  return (
    unless(state.mission !== null, 'prepare-missing', 'no prepare') ?? missingManual(state) ?? close
  )
}

function initialState(): State {
  return {
    mission: null,
    mode: null,
    expected: [],
    received: new Set(),
    oriented: false,
    executed: false,
    current: null,
    runs: new Map(),
    transitions: [],
    closed: false,
  }
}

function verdict(state: State, facts: number, found: WorkflowImpediment | null): WorkflowVerdict {
  return {
    status: found === null ? 'complete' : 'blocked',
    mission: state.mission,
    mode: state.mode,
    executed: state.executed,
    facts,
    transitions: state.transitions.map((item) => ({ ...item })),
    impediment: found,
  }
}

function step(state: State, admission: Admission): Failure | null {
  if (admission.kind === 'repeat') {
    return null
  }
  if (admission.kind === 'refused') {
    return admission.failure
  }
  return precheck(state, admission.fact) ?? dispatch(state, admission.fact)
}

/**
 * Checks the ordered facts of one mission and returns the first impediment.
 * Input is untrusted: every fact is validated before use. Pure and deterministic.
 */
export function verifyWorkflow(facts: readonly unknown[]): WorkflowVerdict {
  const state = initialState()
  const seen = new Map<string, string>()
  for (const [index, value] of facts.entries()) {
    const admission = admit(seen, value, index)
    const problem = step(state, admission)
    if (problem !== null) {
      const fact = admission.kind === 'new' ? admission.fact.id : null
      const id = admission.kind === 'refused' ? admission.fact : fact
      return verdict(state, seen.size, { ...problem, index, fact: id })
    }
  }
  const missing = finish(state)
  const impediment = missing === null ? null : { ...missing, index: facts.length, fact: null }
  return verdict(state, seen.size, impediment)
}
