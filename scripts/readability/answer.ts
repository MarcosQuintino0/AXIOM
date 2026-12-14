import { arrayOf, isRecord, requireThat } from '../../src/core/shared/assertions.js'
import { isCalendarTime } from '../../src/core/shared/calendar.js'
import type { Choice } from './lab.js'

function text(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 500
}

function choice(value: unknown): value is Choice {
  if (!isRecord(value) || !text(value.label)) return false
  const size = Object.keys(value).length
  if (value.action === 'fill') return size === 3 && text(value.value)
  return size === 2 && (value.action === 'read' || value.action === 'click')
}

function noteList(value: unknown) {
  requireThat(arrayOf(value, text) && value.length <= 30, 'Invalid list of reader notes')
  return value
}

function time(value: unknown) {
  requireThat(
    text(value) && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(value),
    'Expected UTC timestamp',
  )
  requireThat(isCalendarTime(value), 'Invalid timestamp')
  return Date.parse(value)
}

function duration(start: unknown, end: unknown) {
  if (start === null && end === null) return null
  const elapsed = time(end) - time(start)
  requireThat(elapsed >= 0, 'Reader finished before starting')
  return elapsed
}

/** Missing conclusions and missing timing are distinct from malformed answers. */
export function parseAnswer(input: unknown, study: string, guideHash: string) {
  requireThat(
    isRecord(input) && input.study === study && input.guideHash === guideHash,
    'Answer belongs to another guide',
  )
  const { reader, identity, actions, expected, observed, startedAt, finishedAt } = input
  requireThat(reader === 'agent' || reader === 'human', 'Unknown reader type')
  requireThat(text(identity), 'Reader identity is required')
  requireThat(arrayOf(actions, choice) && actions.length <= 12, 'Invalid reader actions')
  requireThat(expected === null || text(expected), 'Invalid expected value')
  requireThat(observed === null || text(observed), 'Invalid observed value')
  return {
    reader,
    identity,
    actions,
    expected,
    observed,
    startedAt,
    finishedAt,
    readingMs: duration(startedAt, finishedAt),
    questions: noteList(input.questions),
    ambiguities: noteList(input.ambiguities),
    gaps: noteList(input.gaps),
  }
}

export type Answer = ReturnType<typeof parseAnswer>
