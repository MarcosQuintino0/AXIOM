import { isDeepStrictEqual as equal } from 'node:util'

import { isRecord } from '../tools/browser-values.js'
import type { Screenshot } from '../tools/visual-diff.js'
import type { ComparisonExecution } from './compare-records.js'
import type { ComparisonStep, VersionCheck } from './compare-scope.js'
import {
  type ComparisonCheck,
  type ComparisonInput,
  type ComparisonObservation,
  verdict,
} from './comparison/assessment.js'
import { layers } from './comparison/checks.js'
import { project } from './comparison/observed.js'
import { timeReport } from './comparison/timing-report.js'
import { valueReport } from './comparison/value-report.js'
import { visualReport } from './comparison/visual-report.js'

export type { ComparisonStatus } from '../contracts/comparison.js'
export type { ComparisonExecution, ComparisonRunResult } from './compare-records.js'
export type { ComparisonInput, ComparisonObservation } from './comparison/assessment.js'
export { validateChecks, validatePreconditions } from './comparison/checks.js'
export { project } from './comparison/observed.js'

function matchesVersion(execution: ComparisonExecution, versionCheck: VersionCheck) {
  const version = execution.result?.observations?.find(
    (row) => row.step === execution.versionStep && row.action === 'api',
  )?.value
  return (
    isRecord(version) &&
    version.status === 200 &&
    project(version.body, versionCheck.path) === execution.version
  )
}

function fixtureProblems(
  execution: ComparisonExecution,
  fixture: ComparisonInput['fixture'],
  versionCheck: VersionCheck | undefined,
) {
  const errors = []

  if (versionCheck && !matchesVersion(execution, versionCheck)) {
    errors.push('A versão servida não corresponde à versão registrada')
  }
  for (const item of fixture.preconditions) {
    const value = execution.result?.observations?.find(
      (row) => row.step === execution.indexes[item.step - 1],
    )?.value
    if (value === undefined || !equal(project(value, item.path), item.equals)) {
      errors.push(`O passo ${item.step} não comprovou a precondição da massa`)
    }
  }
  return errors
}

function productReference(operand: unknown, steps: readonly ComparisonStep[], position: number) {
  return (
    isRecord(operand) &&
    typeof operand.ref === 'string' &&
    steps
      .slice(0, position)
      .some(
        (planned) =>
          planned.saveAs === operand.ref &&
          planned.action !== 'assert' &&
          layers.has(planned.action),
      )
  )
}

function assertionEvidence(
  input: ComparisonInput,
  item: ComparisonCheck,
  step: ComparisonStep | undefined,
) {
  if (item.path || typeof item.at !== 'number' || !step) return undefined
  const target =
    isRecord(step.actual) &&
    step.actual.target &&
    Object.keys(step.actual).every((key) => ['target', 'property'].includes(key))
  const position = item.at - 1
  if (
    target ||
    productReference(step.actual, input.steps, position) ||
    productReference(step.expected, input.steps, position)
  )
    return input.assertionSource
  return undefined
}

function assessCheck(
  input: ComparisonInput,
  item: ComparisonCheck,
  problems: string[],
  screenshotCache: Map<string, Screenshot>,
): Omit<ComparisonObservation, 'id' | 'at' | 'layer'> {
  if (problems.length) return verdict('inconclusive', problems.join('. '))
  const { steps, groups } = input
  try {
    if (item.at === 'screenshot') return visualReport(input, item, screenshotCache)
    if (item.layer === 'timing') return timeReport(groups, item)
    const step = typeof item.at === 'number' ? steps[item.at - 1] : undefined
    return valueReport(groups, item, step, assertionEvidence(input, item, step))
  } catch (cause) {
    return verdict(
      'inconclusive',
      `Evidência indisponível. ${cause instanceof Error ? cause.message : String(cause)}`,
    )
  }
}

/** Assesses matched observations from repeated, sealed replays. */
export function compareObservations(input: ComparisonInput) {
  const { checks, fixture, versionCheck, groups } = input
  const missingRun = groups.some((group) =>
    group.some((run) => !run.result || !run.artifactsVerified),
  )
  const problems = missingRun
    ? ['Uma repetição ou sua evidência está incompleta']
    : [
        ...new Set(
          groups.flatMap((group) =>
            group.flatMap((run) => [
              ...fixtureProblems(run, fixture, versionCheck),
              ...(run.result?.unsettledNetwork?.length
                ? ['Uma repetição terminou com intervenção de rede pendente']
                : []),
            ]),
          ),
        ),
      ].sort()
  const screenshotCache = new Map<string, Screenshot>()
  const observations = checks.map((item): ComparisonObservation => ({
    id: item.id,
    at: item.at,
    layer: item.layer,
    ...assessCheck(input, item, problems, screenshotCache),
  }))
  let duration
  if (!missingRun) duration = timeReport(groups, { at: 'duration' })
  const runProblems = groups.flatMap((group) =>
    group
      .filter((run) => run.result?.status === 'error' || !run.result)
      .map((run) => ({
        side: run.side,
        attempt: run.attempt,
        error: run.result?.error?.action ?? run.status,
      })),
  )
  return { observations, duration, problems, runProblems }
}
