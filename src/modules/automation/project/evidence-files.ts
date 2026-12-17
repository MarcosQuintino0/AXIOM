import { cypressBrowser, cypressNode } from './cypress-evidence.js'
import type { Profile } from './input.js'
import {
  playwrightEvidence,
  playwrightReporter,
  playwrightWebSteps,
} from './playwright-evidence.js'

/** Identify API support files that accept persistence observations. */
export const readbackMarker = '// QA readback v3'
/** Identify API support files that publish the entity observed alongside the business field. */
export const entityMarker = '// QA entity v1'

const observationSupport = `export function scalar(value: unknown): value is Scalar {
  return value === null || typeof value === 'boolean' ||
    (typeof value === 'string' && value.length <= 2000) ||
    (typeof value === 'number' && Number.isFinite(value) && !Object.is(value, -0))
}

export function observedValue(value: unknown, describeStructure = false): Observed | undefined {
  if (value === undefined) return { missing: true }
  if (scalar(value)) return { value }
  if (describeStructure && value !== null && typeof value === 'object') {
    return Array.isArray(value) ? { kind: 'array' } : { kind: 'object' }
  }
  return undefined
}
`

function samples(web: boolean) {
  return `export type Outcome = 'passed' | 'failed' | 'interrupted'
type Observed = { value: Scalar } | { missing: true } | { kind: 'object' | 'array' }

interface CapturedCheck extends Check {
  beforeWrite?: Scalar
  entityId?: unknown
  beforeWriteEntityId?: unknown
}

export interface Sample extends CapturedCheck {
  repeat: number
  retry: number
  outcome: Outcome
  actual: unknown
  actualShape?: 'object' | 'array'
  unconfirmed?: boolean${web ? '\n  interruption?: string | undefined' : ''}
}

export interface Reading extends CapturedCheck {
  outcome: Outcome
  observation?: Observed
  centralError?: string
}

${observationSupport}

export function finalizeSample(
  reading: Reading,
  position: { repeat: number; retry: number },
  final: { status: string | undefined; centralOnly: boolean },
): Sample {
  const observation = reading.observation
  let outcome: Outcome = 'interrupted'
  if (observation && reading.outcome === final.status) {
    if (final.status === 'passed' || (final.status === 'failed' && final.centralOnly)) {
      outcome = final.status
    }
  }
  return {
    ...reading, ...position, outcome,
    actual: observation && 'value' in observation ? observation.value : undefined,
    ...(observation && 'kind' in observation ? { actualShape: observation.kind } : {}),
    unconfirmed: outcome === 'interrupted' && reading.outcome !== 'interrupted',
  }
}
`
}

function comparisonModel(readback: boolean, web: boolean) {
  return `export type Scalar = string | number | boolean | null

export interface Check {
  caseId: string
  product: string
  subject: { stage: 'ui' | 'api'${readback ? " | 'persistence'" : ''}; target: string; field: string }
  expected: Scalar
  entityField?: string
}

${samples(web)}`
}

const writer = `import { createHash } from 'node:crypto'
import { lstatSync, mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { stripVTControlCharacters } from 'node:util'

import { type Sample, scalar } from './comparison-model.ts'
import { projectIdentity } from './project-identity.ts'

function required(name: string) {
  const value = process.env[name]
  if (!value || value !== value.trim() || value.length > 500) {
    throw new Error('Expected a capture label in ' + name)
  }
  return value
}

export function captureContext() {
  if (process.env.QA_CAPTURE === undefined) return undefined
  if (process.env.QA_CAPTURE !== 'comparison') {
    throw new Error('QA_CAPTURE must be comparison when enabled')
  }
  return {
    scope: {
      ...projectIdentity,
      organization: required('QA_ORGANIZATION'),
      environment: required('QA_ENVIRONMENT'),
      testRevision: required('QA_TEST_REVISION'),
    },
    delivery: required('QA_DELIVERY'),
    run: required('QA_RUN'),
  }
}

export function fingerprint(value: string) {
  return createHash('sha256').update(stripVTControlCharacters(value).trim().replace(/^Error: /, '')).digest('hex')
}

`

const readingEventsWriter = `function confirmsEntity(sample: Sample, readback: boolean) {
  if (sample.entityField === undefined) return true
  const value = sample.entityId
  return scalar(value) && (typeof value === 'string' || typeof value === 'number') &&
    (!readback || sample.beforeWriteEntityId === value)
}

function readingEvents(
  sample: Sample,
  stage: Sample['subject']['stage'],
  value: unknown,
  entityId: unknown,
) {
  const subject = { ...sample.subject, stage }
  return [
    ...(sample.entityField === undefined ? [] : [
      { subject: { ...subject, field: sample.entityField }, value: entityId },
    ]),
    { subject, value },
  ]
}

`

function attemptEventsWriter(web: boolean) {
  const webInterruption = web
    ? `const webCodes = ${JSON.stringify(Object.values(playwrightWebSteps).map(({ code }) => code))}
    const interruption = sample.interruption && webCodes.includes(sample.interruption)
      ? sample.interruption : undefined
    `
    : ''
  return `function actualValue(sample: Sample) {
  const { actual, actualShape } = sample
  if (actualShape !== undefined) {
    return actual === undefined && sample.subject.stage !== 'ui' &&
      (actualShape === 'object' || actualShape === 'array') ? { kind: actualShape } : undefined
  }
  if (actual === undefined) return { kind: 'missing' }
  return scalar(actual) ? actual : undefined
}

function attemptEvents(sample: Sample, readback = false) {
  if (sample.outcome === 'interrupted') {
    ${webInterruption}const code = sample.unconfirmed ? 'native-comparison-unconfirmed' : ${web ? 'interruption ?? ' : ''}'comparison-not-reached'
    return { events: [], terminal: { kind: 'interrupted', code } }
  }
  const actual = actualValue(sample)
  const supported = scalar(sample.expected) && actual !== undefined
  const equal = actual === sample.expected
  const initial = sample.beforeWrite
  const validInitial = initial !== null && scalar(initial) && initial !== sample.expected
  if (!supported || (readback && !validInitial) || equal !== (sample.outcome === 'passed') ||
    !confirmsEntity(sample, readback)) {
    return { events: [], terminal: { kind: 'interrupted', code: 'comparison-unrepresentable' } }
  }
  const values = [
    ...(readback ? readingEvents(sample, 'api', initial, sample.beforeWriteEntityId) : []),
    ...readingEvents(sample, sample.subject.stage, actual, sample.entityId),
  ]
  const observations = values.map((reading, index) => ({
    kind: 'observation', sequence: index + 1, ...reading,
  }))
  const observation = observations.length
  const comparison = observation + 1
  return {
    events: [
      ...observations,
      { kind: 'comparison', sequence: comparison, actual: observation, expected: { kind: 'literal', value: sample.expected } },
    ],
    terminal: equal ? { kind: 'passed' } : { kind: 'failed', sequence: comparison },
  }
}

`
}

function publication(readback: boolean) {
  const stageMismatch =
    'sample.subject.stage !== expectedStage' +
    (readback ? " && !(scope.profile === 'api' && sample.subject.stage === 'persistence')" : '')
  const distinguishReadback = readback ? ", sample.subject.stage === 'persistence'" : ''
  return `export function publish(context: NonNullable<ReturnType<typeof captureContext>>, sample: Sample) {
  const { scope, delivery, run } = context
  if (sample.product !== scope.product) throw new Error('Comparison product does not match project')
  const expectedStage = scope.profile === 'api' ? 'api' : 'ui'
  if (${stageMismatch}) throw new Error('Comparison layer does not match project')
  const { caseId, repeat, retry } = sample
  for (const ordinal of [repeat, retry]) {
    if (!Number.isSafeInteger(ordinal) || ordinal < 0) throw new Error('Invalid comparison ordinal')
  }
  const attempt = { run, caseId, repeat, retry }
  const trace = { scope, delivery, attempt, ...attemptEvents(sample${distinguishReadback}) }
  const hash = createHash('sha256').update(JSON.stringify({ scope, delivery, attempt })).digest('hex')
  const directory = resolve(import.meta.dirname, '../../qa-evidence')
  mkdirSync(directory, { recursive: true })
  if (!lstatSync(directory).isDirectory()) throw new Error('Evidence directory must not be a link')
  writeFileSync(resolve(directory, hash + '.json'), JSON.stringify(trace, null, 2) + '\\n', { flag: 'wx' })
}
`
}

/** Install the evidence model and adapters used only by explicitly instrumented specs. */
export function evidenceFiles(profile: Profile, project: string, product: string) {
  const identity = JSON.stringify({ project, product, profile })
  const readback = profile === 'api'
  const web = profile === 'playwright'
  const prefix = readback ? readbackMarker + '\n' + entityMarker + '\n' : ''
  const common = {
    'src/support/project-identity.ts':
      "export const projectIdentity: { project: string; product: string; profile: 'playwright' | 'cypress' | 'api' } = " +
      identity +
      '\n',
    'src/support/comparison-model.ts': prefix + comparisonModel(readback, web),
    'src/support/comparison-writer.ts':
      prefix + writer + readingEventsWriter + attemptEventsWriter(web) + publication(readback),
  }
  if (profile === 'cypress')
    return {
      ...common,
      'src/support/comparison-node.ts': cypressNode,
      'src/support/comparison-cypress.ts': cypressBrowser,
    }
  return {
    ...common,
    'src/support/comparison-playwright.ts': prefix + playwrightEvidence,
    'src/support/comparison-reporter.ts': playwrightReporter(web),
  }
}
