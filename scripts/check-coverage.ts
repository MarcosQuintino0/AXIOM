import { mkdirSync, writeFileSync } from 'node:fs'
import { parseArgs } from 'node:util'

import { coverageReport } from './coverage/report.js'

const { values } = parseArgs({
  options: { strict: { type: 'boolean', default: false }, input: { type: 'string' } },
})
const report = coverageReport(process.cwd(), process.env.QA_BASE_SHA, values.input)
const mode = values.strict ? 'strict' : 'report'
mkdirSync('artifacts/engineering', { recursive: true })
writeFileSync(
  'artifacts/engineering/coverage.json',
  JSON.stringify({ ...report, mode }, null, 2) + '\n',
)

function describe({ covered, total, percent, target }: typeof report.lines) {
  return total ? covered + '/' + total + ' (' + percent + '%, target ' + target + '%)' : 'n/a'
}

console.log('Diff coverage (' + mode + '): ' + report.status)
console.log('Lines: ' + describe(report.lines) + '. Branches: ' + describe(report.branches) + '.')
console.log(
  'Engineering: ' +
    report.engineering.status +
    '. Lines: ' +
    describe(report.engineering.lines) +
    '. Branches: ' +
    describe(report.engineering.branches) +
    '.',
)
for (const signal of report.review) console.warn('Review: ' + signal)
for (const error of report.errors) console.warn(error)
if (values.strict && ['unavailable', 'below-target'].includes(report.status)) process.exitCode = 1
