import type { JsonObject } from '../core/types.js'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { redact } from '../context/safety.js'
import { requireThat as check } from '../core/store.js'
import { runExperiment } from '../tools/browser.js'

const privateValue =
  /[\w.%+-]+@[\w.-]+\.[a-z]{2,}|\b\d{3}\.\d{3}\.\d{3}-\d{2}\b|\(\d{2}\)\s*\d{4,5}-\d{4}|\b(?:\d[ -]?){13,19}\b/i
const privateField =
  /password|passwd|secret|token|authorization|cookie|api[-_ ]?key|credential|\bcpf\b|\bemail\b|storage[-_ ]?state/i
const reference = (v: JsonObject | undefined) =>
  v && typeof v === 'object' && typeof v.ref === 'string'
const operators = new Set([
  'equals',
  'notEquals',
  'sameMultiset',
  'contains',
  'greaterThan',
  'lessThan',
])
const actions = new Set([
  'navigate',
  'reload',
  'click',
  'fill',
  'select',
  'check',
  'press',
  'wait',
  'text',
  'cells',
  'api',
  'download',
  'session',
  'geometry',
  'viewport',
  'clock',
  'offline',
  'network',
  'networkWait',
  'networkRelease',
  'assert',
  'inspect',
])

export function cleanText(value: string) {
  return redact(value).replace(new RegExp(privateValue.source, 'gi'), '[REDACTED]')
}

export function validateFixture(value: unknown) {
  if (typeof value === 'string') {
    check(
      cleanText(value) === value,
      'A regressão exige texto e massa sintéticos, sem dados sensíveis',
    )
  } else if (value && typeof value === 'object') {
    for (const [key, entry] of Object.entries(value)) {
      check(
        !privateField.test(key) && cleanText(key) === key,
        'Campo sensível na massa da regressão',
      )
      validateFixture(entry)
    }
  }
}

export function validateSteps(steps: readonly JsonObject[]) {
  check(
    Array.isArray(steps) && steps.length >= 1 && steps.length <= 100,
    'A regressão exige de 1 a 100 passos',
  )
  validateFixture(steps)
  for (const step of steps) {
    check(actions.has(step?.action), 'Use ações de reprodução e asserção na regressão')
    if ('url' in step) {
      check(
        typeof step.url === 'string' &&
          /^\/(?![/\\])/.test(step.url) &&
          !/[\\\s]/.test(step.url) &&
          !privateField.test(decodeURIComponent(step.url)),
        'Use uma rota local relativa à origem, sem dados sensíveis',
      )
    }
    if (['navigate', 'api', 'network'].includes(step.action))
      check('url' in step, 'Indique a rota local do passo')
    if (step.action === 'fill') {
      check(
        !privateField.test(JSON.stringify(step.target ?? '')),
        'Use uma fixture sem preenchimento de credenciais',
      )
    }
    if (step.action === 'wait')
      check(step.target && !('ms' in step), 'Espere por um estado observável')
    if (step.action === 'assert') {
      const { actual, expected, operator } = step
      check(
        (reference(actual) || actual?.target || reference(expected)) &&
          operators.has(operator) &&
          'expected' in step &&
          'actual' in step &&
          !isDeepStrictEqual(actual, expected),
        'Cada asserção deve comparar uma observação com um resultado esperado distinto',
      )
    }
  }
  check(steps.at(-1)?.action === 'assert', 'Termine a regressão com a asserção central')
}

export function loopbackUrl(value: unknown) {
  check(typeof value === 'string' && value.length > 0, 'Informe a URL local da aplicação')
  const url = new URL(value)
  check(
    ['http:', 'https:'].includes(url.protocol) &&
      ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) &&
      !url.username &&
      !url.password &&
      cleanText(decodeURIComponent(url.href)) === decodeURIComponent(url.href) &&
      !privateField.test(decodeURIComponent(url.search)),
    'Use uma URL HTTP(S) local sem credenciais nem dados sensíveis',
  )
  return url
}

/** Inputs to the public regression runner. Pass only declarative steps with synthetic data. */
export interface RegressionInput {
  baseUrl: string
  steps: readonly Record<string, unknown>[]
  outDir?: string
}
/**
 * Replay a local regression after validating its target and steps.
 * Evidence is kept only when the caller provides an output directory.
 * Invalid input rejects the call. A failed assertion is returned as a result.
 */
export async function runRegression({ baseUrl, steps, outDir }: RegressionInput) {
  const url = loopbackUrl(baseUrl)
  validateSteps(steps)
  if (outDir) return runExperiment({ url: url.href, steps, outDir, timeoutMs: 45_000 })

  const dir = await mkdtemp(join(tmpdir(), 'qa-regression-'))
  try {
    return await runExperiment({ url: url.href, steps, outDir: dir, timeoutMs: 45_000 })
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
