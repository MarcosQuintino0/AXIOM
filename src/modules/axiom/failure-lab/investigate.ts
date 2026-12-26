import { type Agent, AgentFailure, type AgentReply } from '../claude-agent.js'
import {
  checkTitles,
  diagnosisContext,
  hypothesisContext,
  InvalidAnswer,
  readDiagnosis,
  readHypothesis,
  schemas,
  systems,
} from './analyst.js'
import { conclude } from './conclude.js'
import type {
  AgentAnswer,
  CheckName,
  CheckResult,
  Correction,
  Diagnosis,
  FieldChange,
  Hypothesis,
  InvestigationView,
  TestRun,
} from './model.js'
import type { RunRequest } from './runner.js'
import { changedCopy, digestOf, specLines, withoutTrigger } from './specs.js'

/** Limit of each call, in dollars. An investigation makes two calls. */
const callBudget = 0.75

export interface InvestigationPorts {
  agent: Agent
  /** Run one test in the browser with restored data. */
  run: (request: RunRequest) => Promise<TestRun>
  /** Digest of the specification kept with the failed run, read again from its record. */
  original: () => string
  /** Persist the current state. Called after every step, so a crash keeps what was proved. */
  save: () => void
  signal: AbortSignal
}

/** Ends the investigation without a conclusion. The message is safe to show. */
export class Stopped extends Error {}

function log(view: InvestigationView, source: string, text: string) {
  view.events.push({ time: new Date().toISOString(), phase: view.phase, source, text })
}
function enter(view: InvestigationView, ports: InvestigationPorts, phase: typeof view.phase) {
  ports.signal.throwIfAborted()
  view.phase = phase
  ports.save()
}

function fill(answer: AgentAnswer, reply: AgentReply) {
  answer.raw = reply.text
  answer.remark = reply.remark
  answer.model = reply.model
  answer.session = reply.session
  answer.costUsd = reply.costUsd
}

/**
 * Ask once. A failed or invalid answer stays visible with its full text, is never repeated on
 * its own and is never replaced by a ready-made one.
 */
async function consult<T>(
  view: InvestigationView,
  ports: InvestigationPorts,
  question: { task: AgentAnswer['task']; context: string; read: (value: unknown) => T },
): Promise<T> {
  const { task, context, read } = question
  const answer: AgentAnswer = {
    task,
    state: 'requested',
    raw: '',
    remark: '',
    problem: '',
    model: '',
    session: '',
    ms: 0,
    costUsd: undefined,
    started: new Date().toISOString(),
  }
  view.answers.push(answer)
  log(view, 'Motor', 'Material enviado ao Claude.')
  ports.save()
  const started = performance.now()
  try {
    const call = { role: 'executor' as const, system: systems[task], schema: schemas[task] }
    const reply = await ports.agent({ ...call, context, budgetUsd: callBudget }, ports.signal)
    fill(answer, reply)
    const value = read(reply.answer)
    answer.state = 'received'
    log(view, 'Claude', 'Resposta recebida e conferida no formato.')
    return value
  } catch (error) {
    ports.signal.throwIfAborted()
    const known = error instanceof InvalidAnswer || error instanceof AgentFailure
    answer.state = error instanceof InvalidAnswer ? 'rejected' : 'failed'
    answer.problem = known ? error.message : 'A chamada ao Claude falhou.'
    if (error instanceof AgentFailure) answer.costUsd = error.costUsd
    throw new Stopped(answer.problem)
  } finally {
    answer.ms = Math.round(performance.now() - started)
    ports.save()
  }
}

const fieldsOf = (view: InvestigationView) =>
  view.failure.spec.steps.flatMap((step) => (step.action === 'open' ? [] : [step.field]))

/** Read one result out of a run. Each check looks at a different fact of the same record. */
function resultOf(view: InvestigationView, check: CheckName, run: TestRun): CheckResult {
  const { expected, observed } = run
  const base = { check, title: checkTitles[check], run }
  if (check === 'records') {
    const { truth } = run
    if (!truth) return { ...base, expected, observed: 'Registros não consultados', matches: false }
    return {
      ...base,
      expected: truth.expected,
      observed: truth.observed,
      matches: truth.matches,
    }
  }
  if (check === 'fields') {
    const wanted = fieldsOf(view)
    // The page changes between steps, so only the field where the test stopped is compared.
    const last = wanted.at(-1) ?? ''
    const present = run.fields.some((field) => field.id === last)
    const list = run.fields.map((field) => field.id).join(', ')
    return { ...base, expected: last, observed: list || 'Nenhum campo lido', matches: present }
  }
  return { ...base, expected, observed, matches: run.status === 'passed' }
}

/** Run the mandatory checks and the ones the agent asked for, in the browser. */
async function check(view: InvestigationView, ports: InvestigationPorts, hypothesis: Hypothesis) {
  const { spec, run } = view.failure
  const add = (name: CheckName, done: TestRun) => {
    const result = resultOf(view, name, done)
    view.checks.push(result)
    const verdict = result.matches ? 'confere' : 'não confere'
    log(view, 'Laboratório', `${result.title}: ${verdict}.`)
    ports.save()
  }
  const repeat = await ports.run({ spec, screen: run.screen, round: 1 })
  // The conclusion always needs these three, whatever the agent asked for.
  for (const name of ['repeat', 'records', 'fields'] as const) add(name, repeat)
  if (run.screen === 42 && hypothesis.cases.some((item) => item.check === 'previous-screen'))
    add('previous-screen', await ports.run({ spec, screen: 41, round: 2 }))
}

/** Why the runs of the copy do not support the change, or empty when they do. */
function objection(runs: TestRun[], control: TestRun) {
  if (runs.some((run) => run.status === 'failed')) return 'A cópia com a mudança também falhou.'
  if (runs.some((run) => !run.truth?.matches))
    return 'A cópia passou, mas os registros do produto não confirmam a regra.'
  if (control.kind !== 'different-value')
    return 'A cópia passa mesmo sem a ação principal. O campo escolhido não prova a regra.'
  return ''
}

/** Try the only permitted change on a copy in memory. The original stays in the failed run. */
async function correct(
  view: InvestigationView,
  ports: InvestigationPorts,
  change: FieldChange,
): Promise<Correction> {
  const { spec, run } = view.failure
  const before = digestOf(spec)
  const original = { before, after: before, lines: specLines(spec) }
  const seen = view.checks.find((item) => item.check === 'repeat')?.run ?? run
  const empty = { change, original, copy: undefined, runs: [], control: undefined }
  if (seen.truth?.matches === false) {
    const reason = 'O produto contraria a regra. Mudar o teste esconderia o defeito.'
    return { ...empty, state: 'refused', reason }
  }
  const { spec: copy, refusal } = changedCopy(spec, change, seen.fields)
  if (!copy) return { ...empty, state: 'refused', reason: refusal }
  log(view, 'Motor', 'Cópia descartável criada em memória. O teste original não foi alterado.')
  ports.save()
  const runs = [
    await ports.run({ spec: copy, screen: run.screen, round: 1 }),
    await ports.run({ spec: copy, screen: run.screen, round: 2 }),
  ]
  const control = await ports.run({ spec: withoutTrigger(copy), screen: run.screen, round: 1 })
  const after = ports.original()
  const reason =
    after === before
      ? objection(runs, control)
      : 'O teste original mudou durante a verificação. A cópia não vale mais.'
  return {
    state: reason ? 'rejected' : 'validated',
    reason: reason || 'A cópia passou duas vezes com dados novos e falhou sem a ação principal.',
    change,
    original: { ...original, after },
    copy: { digest: digestOf(copy), lines: specLines(copy) },
    runs,
    control,
  }
}

async function tryChange(view: InvestigationView, ports: InvestigationPorts, found: Diagnosis) {
  if (!found.change) return
  enter(view, ports, 'correction')
  view.correction = await correct(view, ports, found.change)
  log(view, 'Motor', view.correction.reason)
  ports.save()
}

/** Whole investigation of one failure. The view is changed in place and saved at each step. */
export async function investigate(view: InvestigationView, ports: InvestigationPorts) {
  const { failure } = view
  log(view, 'Pipeline', `Falha lida da execução ${failure.pipeline}: ${failure.spec.title}.`)
  enter(view, ports, 'hypothesis')
  const hypothesis = await consult(view, ports, {
    task: 'hypothesis',
    context: hypothesisContext(failure),
    read: readHypothesis,
  })
  view.hypothesis = hypothesis
  enter(view, ports, 'checks')
  await check(view, ports, hypothesis)
  enter(view, ports, 'diagnosis')
  const diagnosis = await consult(view, ports, {
    task: 'diagnosis',
    context: diagnosisContext(failure, hypothesis, view.checks),
    read: readDiagnosis,
  })
  view.diagnosis = diagnosis
  await tryChange(view, ports, diagnosis)
  enter(view, ports, 'conclusion')
  view.conclusion = conclude({
    failure,
    checks: view.checks,
    diagnosis,
    correction: view.correction,
  })
  log(view, 'Motor', view.conclusion.text)
}
