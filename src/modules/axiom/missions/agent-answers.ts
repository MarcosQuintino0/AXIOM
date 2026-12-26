/* What each call to a real agent must return: the JSON Schema and the reader that enforces it. */
import type { AgentAnswer, AgentAnswers, AgentCase, AgentTask } from './agent-model.js'
import { programSchema, readProgram } from './agent-program.js'
import {
  fieldsOf,
  flagOf,
  integerOf,
  InvalidAnswer,
  listOf,
  textOf,
  wordOf,
} from './agent-reader.js'

/** What the answer may refer to. Without it only the format is checked, as for a stored answer. */
export interface Scope {
  /** Approved rules and acceptance criteria that may support a case. */
  bases: readonly string[]
  /** Cases that the answer must cover, each one exactly once. */
  caseIds: readonly string[]
  executors: number
}

const MAX_CASES = 5
const priorities = ['critical', 'high', 'normal'] as const
const verdicts = ['passed', 'failed', 'unknown'] as const
const reaches = ['direct', 'indirect', 'outside'] as const

/** Each expected item appears once, and nothing else does. */
function covers<T>(found: readonly T[], expected: readonly T[], path: string): void {
  const same = found.length === expected.length && expected.every((item) => found.includes(item))
  if (!same)
    throw new InvalidAnswer(
      `${path} precisa tratar uma única vez de cada um: ${expected.join(', ')}.`,
    )
}

function readCase(value: unknown, path: string, scope: Scope | undefined): AgentCase {
  const names = ['title', 'reason', 'basis', 'priority', 'steps', 'checks']
  const { steps, checks, ...rest } = fieldsOf(value, path, names)
  const basis = textOf(rest.basis, `${path}.basis`, 40)
  if (scope && !scope.bases.includes(basis))
    throw new InvalidAnswer(`${path}.basis precisa ser um destes: ${scope.bases.join(', ')}.`)
  return {
    title: textOf(rest.title, `${path}.title`, 200),
    reason: textOf(rest.reason, `${path}.reason`, 2000),
    basis,
    priority: wordOf(rest.priority, `${path}.priority`, priorities),
    ...readProgram({ steps, checks }, path),
  }
}

const casesOf = (value: unknown, scope: Scope | undefined) =>
  listOf(value, 'cases', [1, MAX_CASES], (entry, path) => readCase(entry, path, scope))

function readAnalysis(value: unknown, scope: Scope | undefined): AgentAnswers['analyze'] {
  const fields = fieldsOf(value, 'resposta', ['analysis', 'impact', 'assignments'])
  const impact = listOf(fields.impact, 'impact', [1, 12], (entry, path) => {
    const item = fieldsOf(entry, path, ['from', 'to', 'reason', 'reach'])
    return {
      from: textOf(item.from, `${path}.from`, 200),
      to: textOf(item.to, `${path}.to`, 200),
      reason: textOf(item.reason, `${path}.reason`, 2000),
      reach: wordOf(item.reach, `${path}.reach`, reaches),
    }
  })
  const assignments = listOf(fields.assignments, 'assignments', [1, 3], (entry, path) => {
    const item = fieldsOf(entry, path, ['executor', 'focus'])
    return {
      executor: integerOf(item.executor, `${path}.executor`, 1, 3),
      focus: textOf(item.focus, `${path}.focus`, 2000),
    }
  })
  if (scope) {
    const expected = Array.from({ length: scope.executors }, (_, index) => index + 1)
    covers(
      assignments.map((item) => item.executor),
      expected,
      'assignments',
    )
  }
  return { task: 'analyze', analysis: textOf(fields.analysis, 'analysis'), impact, assignments }
}

function readAssessment(value: unknown, scope: Scope | undefined): AgentAnswers['assess'] {
  const fields = fieldsOf(value, 'resposta', ['summary', 'readings'])
  const readings = listOf(fields.readings, 'readings', [1, 20], (entry, path) => {
    const item = fieldsOf(entry, path, ['caseId', 'verdict', 'explanation'])
    return {
      caseId: textOf(item.caseId, `${path}.caseId`, 20),
      verdict: wordOf(item.verdict, `${path}.verdict`, verdicts),
      explanation: textOf(item.explanation, `${path}.explanation`, 4000),
    }
  })
  if (scope)
    covers(
      readings.map((item) => item.caseId),
      scope.caseIds,
      'readings',
    )
  return { task: 'assess', summary: textOf(fields.summary, 'summary'), readings }
}

function readJudgement(value: unknown, scope: Scope | undefined): AgentAnswers['judge'] {
  const fields = fieldsOf(value, 'resposta', ['opinion', 'decisions'])
  const decisions = listOf(fields.decisions, 'decisions', [1, 40], (entry, path) => {
    const item = fieldsOf(entry, path, ['caseId', 'agrees', 'reason'])
    return {
      caseId: textOf(item.caseId, `${path}.caseId`, 20),
      agrees: flagOf(item.agrees, `${path}.agrees`),
      reason: textOf(item.reason, `${path}.reason`, 4000),
    }
  })
  if (scope)
    covers(
      decisions.map((item) => item.caseId),
      scope.caseIds,
      'decisions',
    )
  return { task: 'judge', opinion: textOf(fields.opinion, 'opinion'), decisions }
}

function readCases(value: unknown, scope: Scope | undefined) {
  const fields = fieldsOf(value, 'resposta', ['summary', 'cases'])
  return { summary: textOf(fields.summary, 'summary'), cases: casesOf(fields.cases, scope) }
}

type Readers = {
  [Task in AgentTask]: (value: unknown, scope: Scope | undefined) => AgentAnswers[Task]
}
const readers: Readers = {
  analyze: readAnalysis,
  plan: (value, scope) => ({ task: 'plan', ...readCases(value, scope) }),
  assess: readAssessment,
  challenge: (value, scope) => ({ task: 'challenge', ...readCases(value, scope) }),
  judge: readJudgement,
}

/** Validate an answer. Throws `InvalidAnswer` with the place of the first problem. */
export function readAnswer<Task extends AgentTask>(
  task: Task,
  value: unknown,
  scope?: Scope,
): AgentAnswers[Task] {
  return readers[task](value, scope)
}

/** Read an answer that was accepted before and is now stored as text. */
export const storedAnswer = (task: AgentTask, text: string): AgentAnswer =>
  readAnswer(task, JSON.parse(text))

/* -------------------------------------------------------------------- schema */

const text = { type: 'string' }
const words = (values: readonly string[]) => ({ type: 'string', enum: values })
const object = (properties: Record<string, object>) => ({
  type: 'object',
  additionalProperties: false,
  required: Object.keys(properties),
  properties,
})
const list = (properties: Record<string, object>, maxItems: number) => ({
  type: 'array',
  minItems: 1,
  maxItems,
  items: object(properties),
})

/** JSON Schema of the answer of one task. */
export function schemaOf(task: AgentTask, scope: Scope): object {
  const cases = {
    summary: text,
    cases: list(
      {
        title: text,
        reason: text,
        basis: words(scope.bases),
        priority: words(priorities),
        ...programSchema,
      },
      MAX_CASES,
    ),
  }
  const caseId = words(scope.caseIds)
  const schemas: Record<AgentTask, () => object> = {
    analyze: () =>
      object({
        analysis: text,
        impact: list({ from: text, to: text, reason: text, reach: words(reaches) }, 12),
        assignments: list({ executor: { type: 'integer' }, focus: text }, scope.executors),
      }),
    plan: () => object(cases),
    challenge: () => object(cases),
    assess: () =>
      object({
        summary: text,
        readings: list({ caseId, verdict: words(verdicts), explanation: text }, 20),
      }),
    judge: () =>
      object({
        opinion: text,
        decisions: list({ caseId, agrees: { type: 'boolean' }, reason: text }, 40),
      }),
  }
  return schemas[task]()
}
