import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { projectCommand } from '../../src/modules/automation/project/index.js'
import type { WebScript } from '../../src/modules/automation/project/input.js'
import { renderWeb } from '../../src/modules/automation/project/render.js'

function runGenerated(
  context: TestContext,
  profile: 'api' | 'cypress' | 'playwright',
  source: string,
  includeCode = false,
) {
  const root = mkdtempSync(join(tmpdir(), 'qa-final-attempt-'))
  context.after(() => rmSync(root, { recursive: true, force: true }))
  const workspace = join(root, 'projects')
  const checkout = join(root, 'inputs')
  mkdirSync(checkout)
  projectCommand(checkout, ['init', workspace])
  projectCommand(checkout, ['create', workspace, profile, profile, 'store'])
  const project = join(workspace, profile)
  const outcome = spawnSync(process.execPath, ['--input-type=module', '--eval', source], {
    cwd: project,
    encoding: 'utf8',
    env: {
      ...process.env,
      QA_CAPTURE: 'comparison',
      QA_ORGANIZATION: 'qa',
      QA_ENVIRONMENT: 'lab',
      QA_TEST_REVISION: 'test-revision',
      QA_DELIVERY: 'product-build',
      QA_RUN: 'run',
      QA_REPEAT: '3',
    },
  })
  assert.equal(outcome.status, 0, outcome.stderr)
  const folder = join(project, 'qa-evidence')
  return readdirSync(folder)
    .map((file) => JSON.parse(readFileSync(join(folder, file), 'utf8')))
    .map((trace) => [
      trace.attempt.caseId,
      trace.attempt.retry,
      trace.terminal.kind,
      trace.events.length,
      ...(includeCode ? [trace.terminal.code] : []),
    ])
    .sort()
}

test('Playwright publishes only after native results and invalidates unrelated or subsequent failures', (context) => {
  const results = runGenerated(
    context,
    'api',
    `
    import assert from 'node:assert/strict'
    import { existsSync } from 'node:fs'
    import { playwrightComparison } from './src/support/comparison-playwright.ts'
    import ComparisonReporter from './src/support/comparison-reporter.ts'
    const reporter = new ComparisonReporter()
    async function finish(caseId, observed, status, options = {}) {
      const attachments = []
      const info = {
        repeatEachIndex: 0,
        attach: async (name, payload) => attachments.push({ name, body: Buffer.from(payload.body) }),
      }
      const subject = { stage: 'api', target: 'response', field: 'cost' }
      const comparison = playwrightComparison({ caseId, product: 'store', subject, expected: 0 }, info)
      let matcherError
      await comparison.execute(async () => {
        comparison.observe(observed)
        if (options.nextRead) comparison.discard()
        if (observed !== 0) {
          const error = new Error(comparison.label + ': expected zero')
          if (options.nextRead === 'locator') throw error
          throw Object.assign(error, { matcherResult: { name: 'toBe', pass: false } })
        }
      }).catch((error) => { matcherError = { message: 'Error: ' + error.message } })
      const errors = options.errors ?? (matcherError ? [matcherError] : [])
      const title = 'Shows [P4] for the code [' + (options.titleId ?? caseId) + ']'
      reporter.onTestEnd({ title, expectedStatus: 'passed' }, {
        retry: 0, status, attachments, errors, error: errors[0], steps: options.steps ?? [],
      })
    }
    await finish('pass', 0, 'passed')
    await finish('P4', 0, 'passed', { titleId: 'another-case' })
    await finish('central', 15, 'failed')
    await finish('pending-next-read', 15, 'failed', { nextRead: 'pending' })
    await finish('locator-next-read', 15, 'failed', { nextRead: 'locator' })
    await finish('central-and-teardown', 15, 'failed', {
      steps: [{ category: 'fixture', error: { message: 'teardown' }, steps: [] }],
    })
    await finish('after-each', 0, 'failed', { errors: [{ message: 'other error' }] })
    await finish('skip', 0, 'skipped')
    await finish('native-result-missing', 0, undefined)
    assert.equal(existsSync('qa-evidence'), false)
    reporter.onEnd({ status: 'failed' })
  `,
  )
  assert.deepEqual(results, [
    ['after-each', 0, 'interrupted', 0],
    ['central', 0, 'failed', 2],
    ['central-and-teardown', 0, 'interrupted', 0],
    ['locator-next-read', 0, 'interrupted', 0],
    ['native-result-missing', 0, 'interrupted', 0],
    ['pass', 0, 'passed', 2],
    ['pending-next-read', 0, 'interrupted', 0],
    ['skip', 0, 'interrupted', 0],
  ])
})

test('capturing Playwright specs mark preparation, visibility and reading in execution order', () => {
  const rule = {
    decision: 'automate',
    id: 'price',
    product: 'store',
    criterion: 'shipping-price',
    revision: '7',
    layer: 'frontend',
    subject: 'price',
    expected: 'free',
    source: 'docs/shipping.md',
    reason: 'reviewed-repeatable-effect',
  } as const
  const script: WebScript = {
    layer: 'frontend',
    domain: 'shipping',
    behavior: 'price',
    suite: 'Shipping',
    title: 'Shows the shipping price',
    scope: 'Shipping page',
    limit: 'Only the displayed result',
    actions: [{ action: 'visit', path: '/shipping' }],
  }
  const { spec } = renderWeb('playwright', rule, script, true)
  const steps = spec.split('await test.step(').slice(1)
  assert.equal(steps.length, 3)
  assert.match(steps[0] ?? '', /^"QA web: prepare result", \(\) => prepareResult\(page\)/)
  assert.match(
    steps[1] ?? '',
    /^"QA web: verify result visibility", \(\) => expect\(result\.filter\(\{ visible: true \}\)\)\.toHaveCount\(1\)/,
  )
  assert.match(
    steps[2] ?? '',
    /^"QA web: read and compare result", async \(\) => \{\s*await expect\.poll[\s\S]*allInnerTexts\(\)[\s\S]*\.toBe\(expected\)/,
  )
  const polling = (steps[2] ?? '').replace(/\s+/g, ' ')
  assert.ok(
    polling.includes(
      "expect.poll(async () => { comparison.discard() const texts = await result.filter({ visible: true }).allInnerTexts() const [observed] = texts if (texts.length !== 1 || typeof observed !== 'string') return null comparison.observe(observed) return observed",
    ),
  )
  assert.doesNotMatch(renderWeb('playwright', rule, script, false).spec, /test\.step\(/)
})

test('Playwright web publishes fixed interruption codes only for the matching failed native step', (context) => {
  const results = runGenerated(
    context,
    'playwright',
    `
    import { playwrightComparison } from './src/support/comparison-playwright.ts'
    import ComparisonReporter from './src/support/comparison-reporter.ts'
    const reporter = new ComparisonReporter()
    const prepare = 'QA web: prepare result'
    const visibility = 'QA web: verify result visibility'
    const reading = 'QA web: read and compare result'
    const error = { message: 'Sintético que não pode aparecer na evidência' }
    const step = (title, error) => ({ category: 'test.step', title, error, steps: [] })
    async function finish(caseId, options = {}) {
      const attachments = []
      const info = {
        repeatEachIndex: 0,
        attach: async (name, payload) => attachments.push({ name, body: Buffer.from(payload.body) }),
      }
      const subject = { stage: 'ui', target: 'price', field: 'text' }
      const comparison = playwrightComparison({ caseId, product: 'store', subject, expected: 'free' }, info)
      let nativeError = error
      await comparison.execute(async () => {
        if (options.observed !== undefined) comparison.observe(options.observed)
        if (options.pending || options.reread) comparison.discard()
        if (options.reread) comparison.observe(options.reread)
        if (options.status === 'passed') return
        if (options.mismatch) {
          nativeError = { message: 'Error: ' + comparison.label + ': expected free' }
          throw Object.assign(new Error(nativeError.message.slice(7)), {
            matcherResult: { name: 'toBe', pass: false },
          })
        }
        throw new Error(error.message)
      }).catch(() => {})
      const steps = options.steps ?? (options.phase ? [step(options.phase, nativeError)] : [])
      const errors = options.errors ?? (options.status === 'passed' ? [] : [nativeError])
      reporter.onTestEnd({ title: 'Case [' + caseId + ']', expectedStatus: 'passed' }, {
        retry: 0, status: options.status ?? 'failed', attachments, errors, error: errors[0], steps,
      })
    }
    await finish('prepare', { phase: prepare })
    await finish('visibility', { phase: visibility })
    await finish('read', { phase: reading, observed: '15' })
    await finish('central', { phase: reading, observed: '15', mismatch: true })
    await finish('pending', { phase: reading, observed: '15', pending: true, mismatch: true })
    await finish('restored', { phase: reading, observed: '15', reread: 'free', status: 'passed' })
    await finish('pass', { phase: reading, observed: 'free', status: 'passed' })
    await finish('legacy')
    await finish('unknown-marker', { phase: error.message })
    await finish('unrelated-error', { phase: visibility, errors: [{ message: 'Other error' }] })
    await finish('skipped', { phase: visibility, status: 'skipped' })
    await finish('teardown', {
      steps: [step(visibility, error), { category: 'fixture', error, steps: [] }],
    })
    reporter.onEnd({ status: 'failed' })
  `,
    true,
  )
  assert.deepEqual(results, [
    ['central', 0, 'failed', 2, undefined],
    ['legacy', 0, 'interrupted', 0, 'comparison-not-reached'],
    ['pass', 0, 'passed', 2, undefined],
    ['pending', 0, 'interrupted', 0, 'web-read-interrupted'],
    ['prepare', 0, 'interrupted', 0, 'web-preparation-failed'],
    ['read', 0, 'interrupted', 0, 'web-read-interrupted'],
    ['restored', 0, 'passed', 2, undefined],
    ['skipped', 0, 'interrupted', 0, 'comparison-not-reached'],
    ['teardown', 0, 'interrupted', 0, 'comparison-not-reached'],
    ['unknown-marker', 0, 'interrupted', 0, 'comparison-not-reached'],
    ['unrelated-error', 0, 'interrupted', 0, 'comparison-not-reached'],
    ['visibility', 0, 'interrupted', 0, 'web-result-not-visible'],
  ])
})

test('Cypress reconciles scoped observations with final attempts and native terminal errors', (context) => {
  const results = runGenerated(
    context,
    'cypress',
    `
    import assert from 'node:assert/strict'
    import { existsSync } from 'node:fs'
    import { configureComparison } from './src/support/comparison-node.ts'

    const handlers = {}
    configureComparison((event, callback) => { handlers[event] = callback }, { expose: {} })
    const stage = handlers.task['qa:stageComparison']
    const spec = { relative: 'tests/shipping/example.cy.ts' }
    const subject = { stage: 'ui', target: 'price', field: 'text' }
    const matched = { expected: 'free', observation: { value: 'free' }, outcome: 'passed' }
    const disputed = { expected: 'free', observation: { value: '15' }, outcome: 'failed', centralError: 'central' }
    const title = (id) => ['Shows [P4] for the code [' + id + ']']
    function trace(caseId, reading, retry = 0, titleId = caseId) {
      stage({ ...reading, product: 'store', subject, caseId, spec: spec.relative, title: title(titleId), retry })
    }
    function native(caseId, state, displayError = null, states = [state]) {
      return { title: title(caseId), state, displayError, attempts: states.map((state) => ({ state })) }
    }

    trace('pass', matched)
    trace('P4', matched, 0, 'another-case')
    trace('central', disputed)
    trace('after-each', matched)
    trace('central-and-teardown', disputed)
    trace('skipped', matched)
    trace('missing', matched)
    trace('retried', disputed)
    trace('retried', disputed, 1)
    assert.equal(existsSync('qa-evidence'), false)
    handlers['after:spec'](spec, {
      error: null,
      stats: { failures: 4 },
      tests: [
        native('pass', 'passed'), native('central', 'failed', 'AssertionError: central\\n    at case'),
        native('another-case', 'passed'),
        native('after-each', 'failed', 'Error: teardown'),
        native('central-and-teardown', 'failed', 'Error: teardown'),
        native('skipped', 'pending'),
        native('retried', 'failed', 'AssertionError: central', ['failed', 'failed']),
      ],
    })
  `,
  )
  assert.deepEqual(results, [
    ['after-each', 0, 'interrupted', 0],
    ['central', 0, 'failed', 2],
    ['central-and-teardown', 0, 'interrupted', 0],
    ['pass', 0, 'passed', 2],
    ['retried', 0, 'interrupted', 0],
    ['retried', 1, 'failed', 2],
    ['skipped', 0, 'interrupted', 0],
  ])
})
