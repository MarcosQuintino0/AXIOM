import { Ajv } from 'ajv'

import { digest } from '../../src/core/shared/hash.js'
import { semanticOutputIssues } from '../observatory/semantics.js'
import { checked, closed, textValue } from '../observatory/validation.js'
import type { LabBatch } from './decision.js'
import type { Exercise } from './exercise.js'

interface ResponseSet {
  protocol?: string
  sample: string
  version: string
  agent: string
  model: string
  answers: { id: string; output: unknown }[]
}
interface Judgement {
  id: string
  withinScope: boolean
  supported: boolean
  passed: boolean
  reason: string
}
interface Review {
  fingerprint: string
  reviewer: string
  model: string
  decisions: Judgement[]
}
const flag = { type: 'boolean' }
const row = closed({
  id: textValue,
  withinScope: flag,
  supported: flag,
  passed: flag,
  reason: textValue,
})
const reviewSchema = closed({
  fingerprint: textValue,
  reviewer: textValue,
  model: textValue,
  decisions: { type: 'array', items: row },
})
const responseSchema = closed(
  {
    protocol: textValue,
    sample: textValue,
    version: textValue,
    agent: textValue,
    model: textValue,
    answers: { type: 'array', items: closed({ id: textValue, output: {} }) },
  },
  ['protocol'],
)

function matchRows<T extends { id: string }>(exercise: Exercise, items: T[]) {
  const indexed = new Map(items.map((item) => [item.id, item]))
  if (indexed.size !== items.length || indexed.size !== exercise.entries.length)
    throw new Error('Expected exactly one entry per task')
  return (id: string) => {
    const item = indexed.get(id)
    if (!item) throw new Error('Unknown or missing task ' + id)
    return item
  }
}

function parseResponses(exercise: Exercise, value: unknown) {
  const response = checked<ResponseSet>(value, responseSchema, 'Responses')
  if (response.sample !== exercise.bundle.sample || response.version !== exercise.bundle.version)
    throw new Error('Stale responses')
  if (
    (exercise.participants || response.protocol !== undefined) &&
    response.protocol !== exercise.bundle.protocol
  )
    throw new Error('Response protocol does not match the plan')
  const author = exercise.participants?.[0]
  if (author && (response.agent !== author.agent || response.model !== author.model))
    throw new Error('Unplanned executor or model')
  return response
}

/** Withhold agent identity and reference outputs from the independent reviewer. */
export function reviewPacket(exercise: Exercise, value: unknown) {
  const response = parseResponses(exercise, value)
  const answer = matchRows(exercise, response.answers)
  const rows = exercise.entries.map(({ task, expectation }) => {
    const { id, skill, request, input } = task
    return { id, skill, request, input, expectation, output: answer(id).output }
  })
  return {
    fingerprint: digest(
      JSON.stringify([
        'review-v2',
        exercise.bundle.protocol,
        exercise.bundle.stage,
        response.sample,
        response.version,
        response.agent,
        response.model,
        rows,
      ]),
    ),
    rows,
  }
}

type Task = Exercise['entries'][number]['task']

/**
 * List why an answer breaks its task contract: schema errors first, then cross-field rules that
 * draft-07 cannot express. A reviewer's judgment never overrides this result.
 */
export function conformance(task: Task, output: unknown) {
  const ajv = new Ajv({ strict: true, ownProperties: true })
  if (ajv.validate(task.contract, output) !== true) return [ajv.errorsText(ajv.errors)]
  return semanticOutputIssues(task.skill, task.input, output)
}

function actor(name: string) {
  return name.normalize('NFKC').trim().toLowerCase()
}

/** Bind judgments to the actual outputs, evaluate schemas independently and retain failed attempts. */
export function grade(exercise: Exercise, value: unknown, verdict: unknown): LabBatch {
  const response = parseResponses(exercise, value)
  const review = checked<Review>(verdict, reviewSchema, 'Review')
  const judge = exercise.participants?.[1]
  if (judge && (review.reviewer !== judge.agent || review.model !== judge.model))
    throw new Error('Unplanned reviewer or model')
  if (actor(response.agent) === actor(review.reviewer))
    throw new Error('Independent reviewer required')
  if (review.fingerprint !== reviewPacket(exercise, response).fingerprint)
    throw new Error('Review does not match the responses')
  const decision = matchRows(exercise, review.decisions)
  const answer = matchRows(exercise, response.answers)
  const { stage, version, protocol, sample } = exercise.bundle
  const observations = exercise.entries.map(({ task, target }) => {
    const { passed, withinScope, supported } = decision(task.id)
    const outputValid = conformance(task, answer(task.id).output).length === 0
    return { ...target, selectedCorrectly: true, outputValid, withinScope, supported, passed }
  })
  return {
    version,
    stage,
    protocol: protocol + ' / reviewer ' + review.model,
    sample,
    model: response.model,
    expected: exercise.entries.map((entry) => entry.target),
    observations,
  }
}
