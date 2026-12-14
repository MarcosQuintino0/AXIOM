import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'

import { save } from '../../src/core/persistence/json.js'
import { requireThat as check } from '../../src/core/shared/assertions.js'
import { digest } from '../../src/core/shared/hash.js'
import { bytes, decode, object, text } from './files.js'
import { loadStudy, steps, type Study } from './prepare.js'

function stamp(input: unknown) {
  const value = text(input)
  const date = new Date(value)
  check(
    /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(value) &&
      Number.isFinite(date.getTime()) &&
      date.toISOString().slice(0, 19) === value.slice(0, 19),
    'Expected a UTC timestamp',
  )
  return date
}

function period(input: Record<string, unknown>, earliest: string) {
  const start = stamp(input.startedAt)
  const end = stamp(input.finishedAt)
  check(
    start >= stamp(earliest) && end >= start && end.getTime() <= Date.now(),
    'Inconsistent study times',
  )
  return {
    startedAt: start.toISOString(),
    finishedAt: end.toISOString(),
    elapsedMs: end.getTime() - start.getTime(),
  }
}

function strings(input: unknown) {
  check(Array.isArray(input) && input.length <= 100, 'Expected a bounded list')
  return Array.from(input, text)
}

function tied(input: Record<string, unknown>, study: Study) {
  check(input.study === study.study && input.guideHash === study.guideHash, 'Wrong study or guide')
}

function compare(expected: string[], actual: string[]) {
  const required = expected.length
  let completed = 0
  while (completed < required && actual[completed] === expected[completed]) completed++
  const firstDivergence =
    completed === required && completed === actual.length
      ? null
      : {
          step: completed + 1,
          expected: expected[completed] ?? null,
          actual: actual[completed] ?? null,
        }
  return { completed, required, completeness: completed / required, firstDivergence }
}

function answer(input: Record<string, unknown>, study: Study) {
  tied(input, study)
  const identity = text(input.identity)
  check(
    ['human', 'agent'].includes(text(input.reader)) &&
      identity.toLowerCase() !== study.author.toLowerCase(),
    'Expected an independent reader',
  )
  const actions = strings(input.actions)
  const expected = input.expected === null ? null : text(input.expected)
  const observed = input.observed === null ? null : text(input.observed)
  const comparison = compare(
    study.steps.map((step) => step.action),
    actions,
  )
  const questions = strings(input.questions)
  const ambiguities = strings(input.ambiguities)
  const gaps = strings(input.gaps)
  const success =
    !comparison.firstDivergence && expected === study.expected && observed === study.observed
  return {
    reader: text(input.reader),
    identity,
    ...period(input, study.issuedAt),
    actions,
    expected,
    observed,
    ...comparison,
    success,
    questions,
    ambiguities,
    gaps,
    notes: { questions: questions.length, ambiguities: ambiguities.length, gaps: gaps.length },
  }
}

function validation(root: string, file: string, study: Study) {
  check(file.endsWith('.txt'), 'Expected a guide validation download')
  const content = bytes(root, file)
  const [title, session, outcome, ...details] = decode(content).replaceAll('\r\n', '\n').split('\n')
  check(
    title?.startsWith(study.finding + ' · ') &&
      session?.startsWith(study.session + ' · ' + study.run + ' · '),
    'Validation belongs to another finding',
  )
  return { hash: digest(content), outcome: text(outcome), notes: text(details.join('\n')) }
}

function manual(
  root: string,
  input: Record<string, unknown>,
  study: Study,
  reading: ReturnType<typeof answer>,
) {
  tied(input, study)
  check(
    input.identity === reading.identity && input.version === study.version,
    'Wrong reader or laboratory version',
  )
  const trace = steps(input.steps, 0)
  const record = validation(root, text(input.validation), study)
  const actions = compare(
    study.steps.map((step) => step.action),
    trace.map((step) => step.action),
  )
  const observations = compare(
    study.steps.map((step) => step.observation),
    trace.map((step) => step.observation),
  )
  const matchesReading = isDeepStrictEqual(
    reading.actions,
    trace.map((step) => step.action),
  )
  const success =
    !actions.firstDivergence &&
    !observations.firstDivergence &&
    record.outcome === 'Reproduzi o bug'
  return {
    ...period(input, reading.finishedAt),
    trace,
    record,
    actions,
    observations,
    matchesReading,
    success,
  }
}

/** Check declared records without running HTML, contacting a product or changing the original review. */
export function score(root: string, id: string, file: string, execution?: string) {
  const study = loadStudy(root, id)
  const reading = answer(object(root, file), study)
  const recorded = execution ? manual(root, object(root, execution), study, reading) : null
  const report = {
    schema: 1,
    mode: 'manual-record',
    study: id,
    guideHash: study.guideHash,
    finding: study.finding,
    version: study.version,
    reportHash: study.reportHash,
    issuedAt: study.issuedAt,
    scoredAt: new Date().toISOString(),
    reading,
    manual: recorded,
    success: recorded ? reading.success && recorded.success && recorded.matchesReading : null,
  }
  const path = join(study.dir, 'score-' + randomUUID() + '.json')
  save(path, report)
  return { path, ...report }
}
