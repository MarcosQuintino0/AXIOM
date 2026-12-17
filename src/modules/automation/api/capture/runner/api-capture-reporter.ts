import { lstatSync, realpathSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, relative, resolve } from 'node:path'

import type {
  FullResult,
  Reporter,
  TestCase,
  TestResult,
  TestStep,
} from 'playwright/types/testReporter'

import {
  captureAttachment,
  captureLabel,
  type CaptureReport,
  caseIdFromTitle,
  maxPacketBytes,
  type NativeAttempt,
} from './api-capture-model.js'

interface Options {
  project: string
  product: string
}

function required(value: unknown, label: string) {
  if (!captureLabel(value)) throw new Error('Missing or invalid QA API capture ' + label)
  return value
}

function outputLocation(path: string) {
  const root = realpathSync(process.cwd())
  const file = resolve(root, path)
  const parent = dirname(file)
  const fromRoot = relative(root, file)
  if (isAbsolute(path) || !fromRoot || fromRoot.startsWith('..') || isAbsolute(fromRoot))
    throw new Error('QA API capture requires an output file relative to the suite')
  if (!lstatSync(parent).isDirectory() || relative(parent, realpathSync(parent)))
    throw new Error('QA API capture requires an existing output directory without symbolic links')
  return file
}

function captureContext(options: Options) {
  const output = process.env.QA_API_CAPTURE_REPORT
  if (!output) return
  return {
    output,
    scope: {
      organization: required(process.env.QA_ORGANIZATION, 'organization'),
      product: required(options.product, 'product'),
      environment: required(process.env.QA_ENVIRONMENT, 'environment'),
      project: required(options.project, 'project'),
      profile: 'api' as const,
      testRevision: required(process.env.QA_TEST_REVISION, 'test revision'),
    },
    delivery: required(process.env.QA_DELIVERY, 'delivery'),
    run: required(process.env.QA_RUN, 'run'),
  }
}

function failedLifecycle(steps: readonly TestStep[]): boolean {
  return steps.some(
    ({ category, error, steps }) =>
      ((category === 'hook' || category === 'fixture') && error !== undefined) ||
      failedLifecycle(steps),
  )
}

function packets(result: TestResult) {
  return result.attachments
    .filter(({ name }) => name === captureAttachment)
    .slice(0, 2)
    .map(({ body, contentType }) =>
      body && body.length <= maxPacketBytes && contentType === 'application/json'
        ? body.toString('utf8')
        : '',
    )
}

function attempt(test: TestCase, result: TestResult, project: string): NativeAttempt {
  const message = result.errors.length === 1 ? result.errors[0]?.message : undefined
  const assertionToken =
    /^Error: QA direct API comparison mismatch: ([a-f0-9-]{36})$/u.exec(message ?? '')?.[1] ?? null
  return {
    id: test.id,
    project,
    caseId: caseIdFromTitle(test.title),
    retry: result.retry,
    repeat: test.repeatEachIndex,
    status: result.status,
    expectedStatus: test.expectedStatus,
    errorCount: result.errors.length,
    assertionToken,
    lifecycleError: failedLifecycle(result.steps),
    packets: packets(result),
  }
}

/** Preserve native status, retry, lifecycle and capture provenance before normalization. */
export default class ApiCaptureReporter implements Reporter {
  readonly #context: ReturnType<typeof captureContext>
  readonly #attempts: NativeAttempt[] = []
  #globalError = false

  constructor(options: Options) {
    this.#context = captureContext(options)
  }

  onTestEnd(test: TestCase, result: TestResult) {
    if (!this.#context) return
    const project = test.parent.project()
    if (project) this.#attempts.push(attempt(test, result, project.name))
    else this.#globalError = true
  }

  onError() {
    this.#globalError = true
  }

  onEnd(result: FullResult) {
    if (!this.#context) return
    const { output, scope, delivery, run } = this.#context
    const report: CaptureReport = {
      schema: 1,
      scope,
      delivery,
      run,
      status: result.status,
      globalError: this.#globalError,
      attempts: this.#attempts,
    }
    writeFileSync(outputLocation(output), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' })
  }
}
