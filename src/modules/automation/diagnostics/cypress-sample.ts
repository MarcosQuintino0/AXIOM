import { requireThat } from '../../../core/shared/assertions.js'
import { normalizePlaywright, type PlaywrightExpected } from './playwright.js'
import { exact, label } from './playwright-observation.js'
import type { ForensicsInput } from './types.js'

/**
 * Declared limits of the synthetic Cypress sample. It is not the Cypress reporter format: one spec,
 * one project, one test, ordered attempts and `qa-observation` bodies only. Cypress is never run.
 */
const cypressSampleLimits = { titles: 10, attempts: 5, observations: 20 } as const

type SampleStatus = 'passed' | 'failed' | 'skipped'

function statusOf(state: unknown): SampleStatus | undefined {
  if (state === 'passed' || state === 'failed') return state
  return state === 'pending' || state === 'skipped' ? 'skipped' : undefined
}

function readAttempt(value: unknown, retry: number) {
  requireThat(exact(value, ['state', 'qaObservations']), 'Invalid Cypress sample attempt')
  const status = statusOf(value.state)
  const bodies = value.qaObservations
  requireThat(
    status !== undefined &&
      Array.isArray(bodies) &&
      bodies.length <= cypressSampleLimits.observations &&
      bodies.every((body: unknown) => typeof body === 'string'),
    'Invalid Cypress sample attempt',
  )
  const attachments = bodies.map((body: unknown) => ({
    name: 'qa-observation',
    contentType: 'application/json',
    body,
  }))
  return { retry, status, attachments }
}

function readTest(value: unknown) {
  requireThat(exact(value, ['title', 'attempts']), 'Invalid Cypress sample test')
  const { title, attempts } = value
  const titles = Array.isArray(title) ? title.filter(label) : []
  requireThat(
    Array.isArray(title) &&
      titles.length === title.length &&
      titles.length > 0 &&
      titles.every((part) => !part.includes(' > ')) &&
      titles.length <= cypressSampleLimits.titles &&
      Array.isArray(attempts) &&
      attempts.length > 0 &&
      attempts.length <= cypressSampleLimits.attempts,
    'Invalid Cypress sample test',
  )
  const results = attempts.map((attempt: unknown, retry: number) => readAttempt(attempt, retry))
  return { titles, results }
}

/**
 * Convert one synthetic Cypress sample into a Forensics manifest through the Playwright adapter,
 * so attempts, observations and gaps follow the same rules. The case identity is
 * `[title joined by " > ", spec, last title]`, and the attempt index is the retry.
 */
export function normalizeCypressSample(
  sample: unknown,
  expected: PlaywrightExpected,
): ForensicsInput {
  requireThat(
    exact(sample, ['format', 'version', 'spec', 'project', 'tests']) &&
      sample.format === 'qa-cypress-sample' &&
      sample.version === 1,
    'Unsupported Cypress sample',
  )
  const { spec, project, tests } = sample
  requireThat(
    label(spec) && label(project) && Array.isArray(tests) && tests.length === 1,
    'Cypress sample requires one spec, one project and one test',
  )
  const { titles, results } = readTest(tests[0])
  const report = {
    suites: [
      {
        specs: [
          {
            id: titles.join(' > '),
            file: spec,
            title: titles.at(-1),
            tests: [{ projectName: project, results }],
          },
        ],
      },
    ],
  }
  return normalizePlaywright(report, expected)
}
