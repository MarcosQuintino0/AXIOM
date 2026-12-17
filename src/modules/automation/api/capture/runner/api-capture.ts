import { randomUUID } from 'node:crypto'

import { test as base, type TestInfo } from 'playwright/test'

import {
  type Assertion,
  captureAttachment,
  captureLabel,
  caseIdFromTitle,
  type EntityId,
  entityId,
  type EntityReading,
  maxPacketBytes,
  maxRecords,
  mismatchMessage,
  observed,
  type Packet,
  type Phase,
  type PhaseReading,
  phases,
  scalar,
} from './api-capture-model.js'

function entityReading(
  input: NonNullable<Assertion['entity']>,
  effect: string,
  bound: ReadonlyMap<string, EntityId>,
): EntityReading {
  const { alias, field } = input
  const expected = bound.get(alias)
  if (expected === undefined || !captureLabel(field) || field === effect)
    throw new Error('QA API comparison needs a bound entity and a distinct identity field')
  return { alias, field, expected, actual: observed(input.actual) }
}

function checkedAssertion({ criterion, subject, expected }: Assertion) {
  if (
    !captureLabel(criterion) ||
    !captureLabel(subject.target) ||
    !captureLabel(subject.field) ||
    !['request', 'api', 'persistence'].includes(subject.stage) ||
    !scalar(expected)
  ) {
    throw new Error('QA API comparison requires a criterion, a subject and a scalar expectation')
  }
  return {
    criterion,
    subject: { stage: subject.stage, target: subject.target, field: subject.field },
    expected,
  }
}

class ComparisonFailure extends Error {}

async function executePhase<T>(reading: PhaseReading, action: () => Promise<T>): Promise<T> {
  reading.status = 'running'
  try {
    const result = await action()
    reading.status = 'passed'
    return result
  } catch (error) {
    reading.status = error instanceof ComparisonFailure ? 'comparison-failed' : 'failed'
    throw error
  }
}

function awaitPhase<T>(reading: PhaseReading, action: () => Promise<T>): PromiseLike<T> {
  let result: Promise<T> | undefined
  return {
    then(resolve, reject) {
      result ??= executePhase(reading, action)
      return result.then(resolve, reject)
    },
  }
}

class ApiCapture {
  readonly #bindings = new Map<string, EntityId>()
  readonly #packet: Packet
  #closed = false

  constructor(testInfo: TestInfo) {
    const caseId = caseIdFromTitle(testInfo.title)
    if (!caseId) throw new Error('QA API capture requires a case ID at the end of the test title')
    this.#packet = {
      nativeId: testInfo.testId,
      nativeProject: testInfo.project.name,
      caseId,
      retry: testInfo.retry,
      repeat: testInfo.repeatEachIndex,
      readings: [],
      phases: [],
    }
  }

  /** Freeze an identity supplied by setup before independently reading the entity. */
  bindEntity(alias: string, id: unknown) {
    this.ensureOpen()
    if (
      !captureLabel(alias) ||
      !entityId(id) ||
      this.#bindings.has(alias) ||
      this.#bindings.size >= maxRecords
    )
      throw new Error('QA API capture requires a new alias and an exact entity identifier')
    this.#bindings.set(alias, id)
  }

  /** Compare an observed scalar synchronously and associate a hard assertion with the criterion. */
  equal(input: Assertion) {
    this.ensureOpen()
    if (this.#packet.readings.length >= maxRecords)
      throw new Error('QA API comparison limit exceeded')
    const check = checkedAssertion(input)
    const entity = input.entity && entityReading(input.entity, check.subject.field, this.#bindings)
    if (entity && entity.actual !== entity.expected) {
      this.#packet.readings.push({ ...check, entity, outcome: 'entity-mismatch' })
      throw new ComparisonFailure('QA API comparison observed a different entity')
    }
    const actual = observed(input.actual)
    const reading = { ...check, actual, ...(entity && { entity }) }
    if (actual === check.expected) {
      this.#packet.readings.push({ ...reading, outcome: 'match' })
      return
    }
    const token = randomUUID()
    this.#packet.readings.push({ ...reading, outcome: 'mismatch', token })
    throw new ComparisonFailure(mismatchMessage(token))
  }

  /** Run a technical operation only when its returned handle is awaited. */
  phase<T>(phase: Phase, action: () => Promise<T>): PromiseLike<T> {
    this.ensureOpen()
    if (!phases.includes(phase) || this.#packet.phases.length >= maxRecords)
      throw new Error('Invalid QA API phase')
    const reading: PhaseReading = { phase, status: 'unawaited' }
    this.#packet.phases.push(reading)
    return awaitPhase(reading, () => {
      this.ensureOpen()
      return action()
    })
  }

  private ensureOpen() {
    if (this.#closed) throw new Error('QA API capture has already finished')
  }

  /** Attach a snapshot during awaited fixture teardown, before the reporter sees the result. */
  async finish(testInfo: TestInfo) {
    this.#closed = true
    if (process.env.QA_API_CAPTURE_REPORT) {
      const body = JSON.stringify(this.#packet)
      if (Buffer.byteLength(body) > maxPacketBytes)
        throw new Error('QA API capture packet too large')
      await testInfo.attach(captureAttachment, { body, contentType: 'application/json' })
    }
    if (this.#packet.phases.some(({ status }) => status === 'unawaited' || status === 'running'))
      throw new Error('QA API phase must settle before test teardown')
  }
}

/** Supply the direct-authoring capture fixture to an otherwise standard Playwright HTTP test. */
export const test = base.extend<{ capture: ApiCapture }>({
  capture: async ({ request: _request }, use, testInfo) => {
    const capture = new ApiCapture(testInfo)
    try {
      await use(capture)
    } finally {
      await capture.finish(testInfo)
    }
  },
})
