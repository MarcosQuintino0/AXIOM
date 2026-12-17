/** Buffer browser samples in the plugin process until Cypress supplies the spec result. */
export const cypressNode = `import { stripVTControlCharacters } from 'node:util'

import { type Reading, finalizeSample } from './comparison-model.ts'
import { captureContext, publish } from './comparison-writer.ts'

interface Staged extends Reading {
  spec: string
  title: string[]
  retry: number
}

function sampleKey(spec: string, title: string[], retry: number) {
  return JSON.stringify([spec.replaceAll('\\\\', '/'), title, retry])
}

function errorText(value: string | null | undefined) {
  return value === null || value === undefined ? undefined : stripVTControlCharacters(value)
    .split(/\\n +at /, 1)[0]?.trim().replace(/^\\w*Error: /, '')
}

function nativeFailure(test: CypressCommandLine.TestResult, retry: number, reading: Reading) {
  // Cypress 15 reports the error for the final attempt only.
  if (retry !== test.attempts.length - 1 || test.state !== 'failed') return false
  const error = errorText(test.displayError)
  return error !== undefined && error === errorText(reading.centralError)
}

function completeSpec(
  spec: Cypress.Spec,
  results: CypressCommandLine.RunResult,
  lookup: Map<string, Staged | undefined>,
  commit: (sample: ReturnType<typeof finalizeSample>) => void,
  repeat: number,
) {
  const failedTests = results.tests.filter((test) => test.state === 'failed').length
  const usable = !results.error && results.stats?.failures === failedTests
  for (const test of results.tests) {
    for (const [retry, attempt] of test.attempts.entries()) {
      const key = sampleKey(spec.relative, test.title, retry)
      const reading = lookup.get(key)
      if (!reading) continue
      const last = retry === test.attempts.length - 1
      const consistent = last ? test.state === attempt.state : attempt.state !== 'passed'
      const status = usable && consistent ? attempt.state : undefined
      commit(finalizeSample(reading, { repeat, retry }, {
        status, centralOnly: nativeFailure(test, retry, reading),
      }))
    }
  }
}

export function configureComparison(on: Cypress.PluginEvents, config: Cypress.PluginConfigOptions) {
  const context = captureContext()
  config.expose = { ...config.expose, qaComparisonCapture: context !== undefined }
  if (!context) return config
  const repeatLabel = process.env.QA_REPEAT ?? '0'
  const repeat = Number(repeatLabel)
  if (!/^\\d+$/.test(repeatLabel) || !Number.isSafeInteger(repeat)) {
    throw new Error('QA_REPEAT must be a non-negative integer')
  }
  const lookup = new Map<string, Staged | undefined>()
  on('task', {
    'qa:stageComparison'(sample: Staged) {
      if (!sample.title.at(-1)?.endsWith(' [' + sample.caseId + ']')) return null
      const key = sampleKey(sample.spec, sample.title, sample.retry)
      lookup.set(key, lookup.has(key) ? undefined : sample)
      return null
    },
  })
  on('after:spec', (spec, results) => {
    if (Array.isArray(results?.tests)) completeSpec(spec, results, lookup, (sample) => publish(context, sample), repeat)
    lookup.clear()
  })
  return config
}
`

/** Stage only a sample taken directly from the scoped central comparison. */
export const cypressBrowser = `import { type Check, type Outcome, observedValue } from './comparison-model.ts'

export function cypressComparison(check: Check) {
  let actual: string | undefined
  let centralError: string | undefined
  const label = 'Central comparison [' + check.caseId + ']'
  function discard() {
    actual = undefined
    centralError = undefined
  }
  return {
    label,
    start() {
      discard()
      cy.on('fail', (error) => {
        if (error.message.includes(label)) centralError = error.message
        throw error
      })
    },
    discard,
    observe(value: string) {
      actual = value
    },
    publish() {
      const test = Cypress.currentTest
      if (Cypress.expose('qaComparisonCapture') !== true || !test) return
      const matched = actual !== undefined && actual === check.expected
      const outcome: Outcome = matched ? 'passed' : centralError ? 'failed' : 'interrupted'
      const observation = actual === undefined ? undefined : observedValue(actual)
      cy.task('qa:stageComparison', {
        ...check, observation, outcome, centralError,
        spec: Cypress.spec.relative, title: test.titlePath, retry: Cypress.currentRetry,
      }, { log: false })
    },
  }
}
`
