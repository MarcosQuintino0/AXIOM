import { mkdtempSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'

import { read, save } from '../../src/core/persistence/json.js'
import { isRecord, requireThat } from '../../src/core/shared/assertions.js'
import { digest } from '../../src/core/shared/hash.js'
import { type ExperimentResult, runExperiment } from '../../src/tools/browser.js'
import { type Answer, parseAnswer } from './answer.js'
import {
  browserStep,
  caseHash,
  expected,
  fixtureVersion,
  observed,
  reference,
  withLab,
} from './lab.js'

function loadStudy(root: string, study: string) {
  const metadata = read(join(root, 'study.json'))
  const guideHash = digest(readFileSync(join(root, 'reader', 'guide.html')))
  requireThat(
    isRecord(metadata) &&
      metadata.schema === 1 &&
      metadata.study === study &&
      metadata.fixtureVersion === fixtureVersion &&
      metadata.caseHash === caseHash &&
      typeof metadata.toolVersion === 'string' &&
      metadata.guideHash === guideHash,
    'Guide or fixture changed since preparation',
  )
  return {
    study,
    guideHash,
    fixtureVersion,
    caseHash,
    toolVersion: metadata.toolVersion,
    preparedAt: metadata.preparedAt,
  }
}

function replayStatus(answer: Answer, result: ExperimentResult, completed: number) {
  if (result.status === 'passed') return 'executed'
  // A failed action matching the reference says nothing about the reader's accuracy.
  const step = result.error?.step
  if (step && step <= answer.actions.length && step > completed + 1) return 'blocked'
  if (
    step &&
    step <= answer.actions.length &&
    !isDeepStrictEqual(answer.actions[step - 1], reference[step - 1])
  )
    return 'blocked'
  return 'unavailable'
}

function completedSteps(answer: Answer, result: ExperimentResult) {
  let completed = 0
  for (const action of reference) {
    if (!isDeepStrictEqual(action, answer.actions[completed]) || !result.observations[completed])
      break
    completed++
  }
  return completed
}

function lastReading(result: ExperimentResult) {
  const last = result.observations.at(-1)
  return last?.action === 'text' && typeof last.value === 'string' ? last.value : null
}

/** Score only a prefix actually reached in the browser and require a fresh read for success. */
export function measure(answer: Answer, result: ExperimentResult) {
  const completed = completedSteps(answer, result)
  const status = replayStatus(answer, result, completed)
  const actual = lastReading(result)
  const complete = completed === reference.length && answer.actions.length === reference.length
  const matches = {
    expected: answer.expected === expected,
    observed: answer.observed === observed,
    reproduced: actual === observed,
  }
  const success =
    status === 'unavailable'
      ? null
      : complete &&
        status === 'executed' &&
        matches.expected &&
        matches.observed &&
        matches.reproduced
  return {
    answer,
    status,
    success,
    matches,
    actual,
    completed,
    required: reference.length,
    completeness: status === 'unavailable' ? null : completed / reference.length,
    replayMs: result.durationMs,
    stoppedAt: result.error?.step ?? null,
    questions: answer.questions.length,
    ambiguities: answer.ambiguities.length,
    gaps: answer.gaps.length,
  }
}

async function replay(dir: string, answer: Answer) {
  const outDir = join(dir, answer.reader)
  const steps = answer.actions.map(browserStep)
  const result = await withLab((url) => runExperiment({ url, outDir, steps, timeoutMs: 15000 }))
  save(join(outDir, 'result.json'), result)
  return measure(answer, result)
}

function compare(entries: ReturnType<typeof measure>[]) {
  const agent = entries.find(({ answer }) => answer.reader === 'agent')
  const human = entries.find(({ answer }) => answer.reader === 'human')
  if (!agent || !human || agent.success === null || human.success === null) return null
  const readingMs =
    agent.answer.readingMs === null || human.answer.readingMs === null
      ? null
      : agent.answer.readingMs - human.answer.readingMs
  return {
    sameOutcome: agent.success === human.success,
    agentMinusHuman: {
      readingMs,
      completed: agent.completed - human.completed,
      questions: agent.questions - human.questions,
      ambiguities: agent.ambiguities - human.ambiguities,
      gaps: agent.gaps - human.gaps,
    },
  }
}

/** Re-evaluate one reader or a matched pair sequentially in separate Chromium instances. */
export async function scoreStudy(parent: string, study: string, files: string[]) {
  requireThat(/^case-[a-z0-9]{6}$/i.test(study), 'Invalid study ID')
  requireThat(files.length === 1 || files.length === 2, 'Supply one response or a matched pair')
  const root = join(parent, study)
  const metadata = loadStudy(root, study)
  const answers = files.map((file) => parseAnswer(read(file), study, metadata.guideHash))
  requireThat(
    new Set(answers.map(({ reader }) => reader)).size === files.length,
    'Expected one reader per type',
  )
  const directory = mkdtempSync(join(root, 'score-'))
  const entries: ReturnType<typeof measure>[] = []
  for (const answer of answers) entries.push(await replay(directory, answer))
  const report = {
    schema: 1,
    ...metadata,
    scoredAt: new Date().toISOString(),
    entries,
    comparison: compare(entries),
  }
  const path = join(directory, 'score.json')
  save(path, report)
  return { path, ...report }
}
