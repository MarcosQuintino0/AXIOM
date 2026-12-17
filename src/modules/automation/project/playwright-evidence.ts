const attachment = 'qa-central-comparison-v2'

/** Identify the generated web steps and the fixed diagnostic codes they can produce. */
export const playwrightWebSteps = {
  prepare: { title: 'QA web: prepare result', code: 'web-preparation-failed' },
  visibility: { title: 'QA web: verify result visibility', code: 'web-result-not-visible' },
  read: { title: 'QA web: read and compare result', code: 'web-read-interrupted' },
} as const

/** Stage an observation on the native attempt instead of writing a verdict from its body. */
export const playwrightEvidence = `import type { TestInfo } from '@playwright/test'

import { type Check, type Outcome, type Scalar, observedValue, scalar } from './comparison-model.ts'
import { captureContext, fingerprint } from './comparison-writer.ts'

function centralMismatch(error: unknown, label: string): error is Error {
  if (!(error instanceof Error) || !error.message.includes(label) || !('matcherResult' in error)) return false
  const result = error.matcherResult
  return result !== null && typeof result === 'object' &&
    'name' in result && result.name === 'toBe' && 'pass' in result && result.pass === false
}

export function playwrightComparison(check: Check, testInfo: TestInfo) {
  const context = captureContext()
  let current: { value: unknown; entityId: unknown } | undefined
  let initial: { value: Scalar; entityId: unknown } | undefined
  let settled = false
  const label = 'Central comparison [' + check.caseId + ']'
  return {
    discard() {
      // A timed-out poll may reuse an earlier matcher error while the next read is pending.
      current = undefined
    },
    observe(value: unknown, entityId?: unknown) {
      if (settled) return
      current = { value, entityId }
    },
    beforeWrite(value: unknown, entityId?: unknown) {
      if (!settled && value !== null && scalar(value)) initial = { value, entityId }
    },
    label,
    async execute(compare: () => Promise<void>) {
      let outcome: Outcome = 'interrupted'
      let centralError: string | undefined
      try {
        await compare()
        if (current) outcome = 'passed'
      } catch (error) {
        if (current && centralMismatch(error, label)) {
          outcome = 'failed'
          centralError = fingerprint(error.message)
        }
        throw error
      } finally {
        settled = true
        if (context) {
          const sample = {
            ...check, outcome, centralError, repeat: testInfo.repeatEachIndex,
            observation: current ? observedValue(current.value, check.subject.stage !== 'ui') : undefined,
            ...(initial && outcome !== 'interrupted' ? { beforeWrite: initial.value } : {}),
            ...(check.entityField && outcome !== 'interrupted' ? {
              entityId: current?.entityId,
              beforeWriteEntityId: initial?.entityId,
            } : {}),
          }
          await testInfo.attach('${attachment}', {
            body: JSON.stringify(sample),
            contentType: 'application/json',
          })
        }
      }
    },
  }
}
`

const webReporter = `
const webSteps = new Map(${JSON.stringify(
  Object.values(playwrightWebSteps).map(({ title, code }) => [title, code]),
)})

function failedWebStep(steps: TestStep[], finalError: string | undefined) {
  if (finalError === undefined) return
  const matching = steps.filter((step) =>
    step.category === 'test.step' && webSteps.has(step.title) && step.error?.message === finalError,
  )
  const [step] = matching
  if (matching.length === 1 && step) return webSteps.get(step.title)
}
`

function readSampleReporter(web: boolean) {
  const finalized = `finalizeSample(reading, { repeat: reading.repeat, retry: result.retry }, {
    status, centralOnly: sameError,
  })`
  const finalize = web
    ? `const sample = ${finalized}
  const technicalFailure = reading.outcome === 'interrupted' &&
    (status === 'failed' || status === 'timedOut')
  return { ...sample, interruption: technicalFailure ? failedWebStep(result.steps, finalError) : undefined }`
    : 'return ' + finalized
  return `
function readSample(test: TestCase, result: TestResult): Sample | undefined {
  const records = result.attachments.filter((item) => item.name === '${attachment}')
  const record = records.length === 1 ? records[0] : undefined
  if (!record?.body) return
  const reading = JSON.parse(record.body.toString('utf8')) as Reading & { repeat: number }
  if (!test.title.endsWith(' [' + reading.caseId + ']')) return
  const usable = test.expectedStatus === 'passed' && !failedHook(result.steps)
  const finalError = result.errors.length === 1 ? result.error?.message : undefined
  const sameError = finalError !== undefined && fingerprint(finalError) === reading.centralError
  const consistent = result.status !== 'passed' || result.errors.length === 0
  const status = usable && consistent ? result.status : undefined
  ${finalize}
}
`
}

const reporterHeader = `import type { FullResult, Reporter, TestCase, TestResult, TestStep } from '@playwright/test/reporter'

import { type Sample, type Reading, finalizeSample } from './comparison-model.ts'
import { captureContext, fingerprint, publish } from './comparison-writer.ts'

function failedHook(steps: TestStep[]): boolean {
  return steps.some((step) =>
    ((step.category === 'hook' || step.category === 'fixture') && step.error !== undefined) ||
    failedHook(step.steps),
  )
}
`

const reporterClass = `
export default class ComparisonReporter implements Reporter {
  private readonly context = captureContext()
  private readonly samples: Sample[] = []
  private fatal = false

  onTestEnd(test: TestCase, result: TestResult) {
    if (!this.context) return
    const sample = readSample(test, result)
    if (sample) this.samples.push(sample)
  }

  onError() {
    this.fatal = true
  }

  onEnd(result: FullResult) {
    if (!this.context) return
    const incomplete = this.fatal || result.status === 'interrupted' || result.status === 'timedout'
    for (const sample of this.samples) {
      publish(this.context, incomplete
        ? { ...sample, outcome: 'interrupted', unconfirmed: true }
        : sample)
    }
  }
}
`

/** Publish only after Playwright reports the native attempt and completes run teardown. */
export function playwrightReporter(web: boolean) {
  return reporterHeader + (web ? webReporter : '') + readSampleReporter(web) + reporterClass
}
