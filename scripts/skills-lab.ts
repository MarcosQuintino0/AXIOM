import { mkdirSync, writeFileSync } from 'node:fs'
import { parseArgs } from 'node:util'

import { parseBatch } from './lab/comparison/sample.js'
import { compareBatches, evaluateBatch } from './lab/decision.js'
import { prepareExercise } from './lab/exercise.js'
import { grade, reviewPacket } from './lab/grading.js'
import { loadData } from './observatory/validation.js'

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    repetitions: { type: 'string', default: '1' },
    reserve: { type: 'string' },
    budget: { type: 'string' },
  },
})
const [command, first, second] = positionals
function write(
  name: string,
  data: unknown,
  stage: 'holdout' | 'development' = values.reserve ? 'holdout' : 'development',
) {
  const folder = 'artifacts/lab/' + stage
  mkdirSync(folder, { recursive: true })
  const file = folder + '/' + name + '.json'
  writeFileSync(file, JSON.stringify(data, null, 2) + '\n')
  console.log(file)
}
function read(path: string | undefined) {
  if (!path) throw new Error('Missing input file')
  return loadData(path)
}
function exercise() {
  const repetitions = Number(values.repetitions)
  if (values.reserve && !values.budget)
    throw new Error('A reserved exercise requires a reviewed budget')
  return prepareExercise(
    '.',
    repetitions,
    values.reserve ? read(values.reserve) : undefined,
    values.budget ? read(values.budget) : undefined,
  )
}

function compare() {
  // compareBatches validates both complete batch schemas before accepting any results.
  const baseline = parseBatch(read(first))
  const candidate = parseBatch(read(second))
  if (baseline.stage !== candidate.stage) throw new Error('Cannot mix development and holdout')
  const result = compareBatches(baseline, candidate)
  write('comparison', result, baseline.stage)
  if (!result.comparable || result.decision === 'regression') process.exitCode = 1
}

if (command === 'prepare' && positionals.length === 1) write('tasks', exercise().bundle)
else if (command === 'review' && positionals.length === 2)
  write('review', reviewPacket(exercise(), read(first)))
else if (command === 'score' && positionals.length === 3) {
  const batch = grade(exercise(), read(first), read(second))
  const result = evaluateBatch(batch)
  write('batch', batch)
  write('assessment', result)
  console.log(result.overall)
  if (!result.complete || result.eligibility === 'blocked') process.exitCode = 1
} else if (command === 'compare' && positionals.length === 3) compare()
else
  throw new Error(
    'Use prepare, review <answers>, score <answers> <decisions>, or compare <baseline> <candidate>',
  )
