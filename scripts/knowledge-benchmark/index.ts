import { readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'

import { requireThat } from '../../src/core/shared/assertions.js'
import { exercises } from './cases.js'
import { parseChallenge } from './challenge.js'
import { measure } from './measure.js'
import { compareSuite } from './study.js'

function run() {
  const flag = { type: 'boolean', default: false } as const
  const { values } = parseArgs({ options: { continuation: flag, study: flag, external: flag } })
  requireThat(!values.external || values.study, 'Use --external only with --study')
  if (!values.study) return measure(values.continuation)
  requireThat(!values.continuation, 'Study includes the continuation profiles')
  if (!values.external) return compareSuite(exercises)
  const raw = readFileSync(0, 'utf8')
  requireThat(raw.length <= 4_000_000, 'Study input too large')
  const input: unknown = JSON.parse(raw)
  return compareSuite(parseChallenge(input))
}
try {
  console.log(JSON.stringify(run(), null, 2))
} catch (error) {
  const position = error instanceof Error && /^Exercise [0-9]+:/.exec(error.message)?.[0]
  console.error(
    position || 'Could not run synthetic benchmark.',
    'Check input, options and study constraints.',
  )
  process.exitCode = 1
}
