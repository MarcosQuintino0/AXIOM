import { readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'

import { requireThat } from '../../src/core/shared/assertions.js'
import { strictJson } from '../../src/modules/automation/json.js'
import { auditPilot } from './audit.js'
import { exercises } from './cases.js'
import { parseChallenge } from './challenge.js'
import { diagnose } from './diagnose.js'
import { compareHistory } from './history.js'
import { measure } from './measure.js'
import { summarizeOutcomes } from './outcomes.js'
import { compareParity, decodeParity, readParity } from './parity.js'
import { compareRegression } from './regression.js'
import { sealBatch } from './seal.js'
import { runSentinel } from './sentinel.js'
import { summarizeStages } from './stages.js'
import { compareSuite } from './study.js'

const flag = { type: 'boolean', default: false } as const
const options = {
  continuation: flag,
  study: flag,
  external: flag,
  diagnose: flag,
  stages: flag,
  parity: flag,
  audit: flag,
  seal: flag,
  outcomes: flag,
  regression: flag,
  history: flag,
  sentinel: flag,
}

const measurements = ['parity', 'seal', 'audit', 'outcomes', 'regression', 'history'] as const

async function measureInput(mode: (typeof measurements)[number]) {
  const bytes = await readParity(process.stdin)
  if (mode === 'regression' || mode === 'history') {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    const compare = mode === 'history' ? compareHistory : compareRegression
    const result = compare(strictJson(text))
    if (result.regressed) process.exitCode = 2
    return result
  }
  const input = decodeParity(bytes)
  if (mode === 'parity') return compareParity(input)
  if (mode === 'seal') return sealBatch(input)
  if (mode === 'outcomes') {
    const summary = summarizeOutcomes(input)
    if (summary.signals.length) process.exitCode = 2
    return summary
  }
  const result = auditPilot(input)
  if (result.vetoes.length) process.exitCode = 2
  return result
}

function measureSentinel() {
  const result = runSentinel()
  if (result.totals.failed) process.exitCode = 2
  return result
}

async function run() {
  const { values } = parseArgs({ options })
  const mode = measurements.find((key) => values[key])
  if (mode || values.sentinel) {
    requireThat(Object.values(values).filter(Boolean).length === 1, 'Use one measurement at a time')
    return mode ? measureInput(mode) : measureSentinel()
  }
  requireThat(!values.external || values.study, 'Use --external only with --study')
  requireThat(!values.diagnose || values.external, 'Diagnosis requires external study cases')
  requireThat(!values.stages || values.external, 'Stages require external study cases')
  requireThat(!(values.stages && values.diagnose), 'Use either --stages or --diagnose')
  if (!values.study) return measure(values.continuation)
  requireThat(!values.continuation, 'Study includes the continuation profiles')
  if (!values.external) return compareSuite(exercises)
  const raw = readFileSync(0, 'utf8')
  requireThat(raw.length <= 4_000_000, 'Study input too large')
  const input: unknown = JSON.parse(raw)
  const challenges = parseChallenge(input)
  if (values.stages)
    return {
      protocol: 'knowledge-stages/1',
      rows: challenges.map((entry) => summarizeStages(entry)),
    }
  if (values.diagnose)
    return {
      protocol: 'knowledge-diagnosis/1',
      rows: challenges.map((entry) => {
        const { missing, ...observation } = diagnose(entry)
        return { ...observation, causes: missing.map((item) => item.reason).sort() }
      }),
    }
  return compareSuite(challenges)
}

async function main() {
  try {
    console.log(JSON.stringify(await run(), null, 2))
  } catch (error) {
    const position = error instanceof Error && /^Exercise [0-9]+:/.exec(error.message)?.[0]
    console.error(
      position || 'Could not run synthetic benchmark.',
      'Check input, options and study constraints.',
    )
    process.exitCode = 1
  }
}

void main()
