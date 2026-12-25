/**
 * Thermometer: `npm run termometro -- [--base PREVIOUS_CHECKOUT] [--gravar]`.
 * It warns about worse results and never fails because of them.
 */
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

import { measure } from './measure.js'
import { type Answers, answers, compare, render, status } from './report.js'

const root = fileURLToPath(new URL('../../', import.meta.url))
const file = join(root, 'evals/baselines/termometro.json')
const { values } = parseArgs({
  options: { base: { type: 'string' }, gravar: { type: 'boolean' } },
})

const started = performance.now()
const current = await measure(root)
if (current.skipped.length)
  throw new Error('Could not load the product for: ' + current.skipped.join(', '))
const after = answers(current.readings)

if (values.gravar) writeFileSync(file, JSON.stringify(after, null, 2) + '\n')
// type rationale: this command writes the reference and its changes are reviewed in the PR.
const reference = compare(JSON.parse(readFileSync(file, 'utf8')) as Answers, after)

let previous,
  notMeasured: string[] = []
if (values.base) {
  const before = await measure(resolve(values.base))
  if (before.readings.length) {
    previous = compare(answers(before.readings), after)
    notMeasured = previous.added
    previous = { ...previous, added: [] }
  }
}

const text = render({
  readings: current.readings,
  reference,
  previous,
  notMeasured,
  milliseconds: performance.now() - started,
})
console.log(text)
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + '\n')
const worse = [reference, previous].some(
  (item) => item && ['PIOROU', 'MISTO'].includes(status(item)),
)
if (worse && process.env.GITHUB_ACTIONS)
  console.log('::warning title=Termômetro::Um resultado piorou. Veja o resumo desta execução.')
