import { setTimeout as delay } from 'node:timers/promises'

import type { Locator } from 'playwright'

import { runAssertion } from './browser-assertion.js'
import {
  locatorFor,
  locatorValue,
  readCells,
  readControls,
  readGeometry,
  snapshot,
} from './browser-dom.js'
import { downloadObservation, requestObservation } from './browser-http.js'
import { clockTime, requiredString, viewportSize } from './browser-operation.js'
import { localUrl } from './browser-origin.js'
import type { ExperimentStep, StepContext } from './browser-types.js'
import { savedValue } from './browser-values.js'

type Action = (step: ExperimentStep, context: StepContext) => unknown
type WaitState = NonNullable<NonNullable<Parameters<Locator['waitFor']>[0]>['state']>

function target(step: ExperimentStep, { page }: StepContext): Locator {
  return locatorFor(page, step.target)
}

async function navigate(step: ExperimentStep, { page, base, timeout }: StepContext) {
  const url = localUrl(step.url, new URL(page.url()))
  localUrl(url.href, base)
  await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout })
}

async function setOffline(step: ExperimentStep, { context, network }: StepContext) {
  if (typeof step.enabled !== 'boolean') throw new Error('offline.enabled must be a boolean')
  await context.setOffline(step.enabled)
  network.setOffline(step.enabled)
}

async function fill(step: ExperimentStep, context: StepContext) {
  if (typeof step.value !== 'string') throw new Error('fill.value must be a string')
  await target(step, context).fill(step.value, { timeout: context.timeout })
}

async function check(step: ExperimentStep, context: StepContext) {
  const checked = step.checked ?? true
  if (typeof checked !== 'boolean') throw new Error('check.checked must be a boolean')
  await target(step, context).setChecked(checked, { timeout: context.timeout })
}

function select(step: ExperimentStep, context: StepContext) {
  const values: unknown[] = Array.isArray(step.value) ? step.value : [step.value]
  if (!values.every((value) => typeof value === 'string'))
    throw new Error('select.value must be a string or array of strings')
  return target(step, context).selectOption(
    values.map((value) => ({ value })),
    { timeout: context.timeout },
  )
}

async function waitForChange(step: ExperimentStep, context: StepContext) {
  const { saved, timeout } = context
  const previous = savedValue(step.changedFrom, saved)
  if (
    typeof previous !== 'string' ||
    !step.target ||
    step.ms !== undefined ||
    step.state !== undefined
  )
    throw new Error('wait.changedFrom requires prior text and a unique target, without ms or state')
  const field = target(step, context)
  const end = performance.now() + timeout
  while (performance.now() < end) {
    await field.waitFor({ state: 'visible', timeout: Math.max(1, end - performance.now()) })
    const value = await locatorValue(field, 'text', Math.max(1, end - performance.now()))
    if (value && value !== previous.trim()) return value
    await delay(40)
  }
  throw new Error('Text transition not observed within the remaining budget')
}

async function wait(step: ExperimentStep, context: StepContext) {
  if (Object.hasOwn(step, 'changedFrom')) return waitForChange(step, context)
  if (step.target !== undefined) {
    // The locator validates its supported wait states.
    const state = (step.state ?? 'visible') as WaitState
    await target(step, context).waitFor({ timeout: context.timeout, state })
    return
  }
  const { ms } = step
  if (
    typeof ms !== 'number' ||
    !Number.isInteger(ms) ||
    ms < 0 ||
    ms >= context.timeout ||
    ms > 4000
  )
    throw new Error('wait.ms must be within the remaining budget and between 0 and 4000')
  return delay(ms)
}

const commandActions = new Map<string, Action>([
  ['clock', (step, { page }) => page.clock.setFixedTime(clockTime(step.time))],
  ['viewport', (step, { page }) => page.setViewportSize(viewportSize(step))],
  ['offline', setOffline],
  [
    'network',
    (step, { network }) =>
      network.arm({ rule: step.rule, url: step.url, effect: step.effect, ms: step.ms }),
  ],
  ['networkRelease', (step, { network }) => network.release(step.rule)],
  ['navigate', navigate],
  [
    'reload',
    async (_step, { page, timeout }) => {
      await page.reload({ waitUntil: 'domcontentloaded', timeout })
    },
  ],
  ['click', (step, context) => target(step, context).click({ timeout: context.timeout })],
  ['fill', fill],
  ['check', check],
  [
    'press',
    (step, context) =>
      target(step, context).press(requiredString(step.key, 'press.key'), {
        timeout: context.timeout,
      }),
  ],
  ['wait', wait],
])

const observationActions = new Map<string, Action>([
  ['snapshot', (_step, { page, base, timeout }) => snapshot(page, base, timeout)],
  [
    'formAudit',
    async (step, context) => {
      const { formAudit } = await import('./form-audit.js')
      const root = step.target ? target(step, context) : context.page.locator('body')
      return formAudit(root, context.timeout)
    },
  ],
  [
    'inspect',
    async (step, context) => {
      const { inspect } = await import('./inspect.js')
      return inspect(target(step, context), context.timeout)
    },
  ],
  [
    'geometry',
    (step, context) => {
      const element =
        step.target === undefined ? context.page.locator('html') : target(step, context)
      return readGeometry(element, context.timeout)
    },
  ],
  [
    'networkWait',
    (step, { network, timeout }) => network.wait({ rule: step.rule, state: step.state }, timeout),
  ],
  ['select', select],
  [
    'text',
    (step, context) =>
      locatorValue(target(step, context), step.all ? 'texts' : 'text', context.timeout),
  ],
  [
    'controls',
    (step, context) => {
      const root = step.target ? target(step, context) : context.page.locator('body')
      return readControls(root, context.timeout)
    },
  ],
  ['cells', (step, context) => readCells(target(step, context), context.timeout)],
  ['assert', runAssertion],
  ['api', requestObservation],
  [
    'database',
    (step, { databaseReader }) => {
      if (typeof databaseReader !== 'function') throw new Error('Leitura de banco não autorizada')
      return databaseReader(step)
    },
  ],
  ['download', downloadObservation],
])

/** Identifies actions that produce a value eligible for a saved reference. */
export function canSaveObservation(action: string, step: ExperimentStep): boolean {
  return observationActions.has(action) || (action === 'wait' && Object.hasOwn(step, 'changedFrom'))
}

/** Dispatches a declarative action in an initialized browser session. */
export async function runStep(step: ExperimentStep, context: StepContext): Promise<unknown> {
  const action = requiredString(step?.action, 'action')
  const execute = observationActions.get(action) ?? commandActions.get(action)
  if (!execute) throw new Error(`Unsupported action: ${action}`)
  return execute(step, context)
}
