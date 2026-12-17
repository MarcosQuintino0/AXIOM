import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import { fileURLToPath } from 'node:url'

import { requireThat as check } from '../../../../core/shared/assertions.js'
import { attemptKey, scopeKey } from '../../diagnostics/identity.js'
import type { Batch } from '../../diagnostics/types.js'
import { isDiagnosticBatch } from '../../diagnostics/validation.js'
import { normalizeAttempt } from './normalize.js'
import { captureInput } from './validation.js'

const captureModel = new URL('./runner/api-capture-model.ts', import.meta.url)

function capturePath(file: URL) {
  return 'tools/core/' + basename(fileURLToPath(file))
}

export const CAPTURE_MODEL = capturePath(captureModel)

const templates = [
  new URL('./runner/api-capture.ts', import.meta.url),
  captureModel,
  new URL('./runner/api-capture-reporter.ts', import.meta.url),
]

/** Distribute repository-checked TypeScript without embedding the QA Intelligence CLI. */
export function apiCaptureFiles(): Record<string, string> {
  return Object.fromEntries(
    templates.map((file) => {
      const source = readFileSync(file, 'utf8')
      const suite = source
        .replaceAll('\r\n', '\n')
        .replace("from 'playwright/test'", "from '@playwright/test'")
        .replace("from 'playwright/types/testReporter'", "from '@playwright/test/reporter'")
        .replace("from './api-capture-model.js'", "from './api-capture-model.ts'")
      return [capturePath(file), suite]
    }),
  )
}

/** Convert an opt-in Playwright capture to a diagnostic batch without approving coverage. */
export function convertApiCapture(input: unknown) {
  const { scope, delivery, expected, nativeProject, report } = captureInput(input)
  check(
    scopeKey(scope) === scopeKey(report.scope) && delivery === report.delivery,
    'API capture report identity does not match the declaration',
  )
  check(
    expected.every(({ run }) => run === report.run) &&
      new Set(expected.map(attemptKey)).size === expected.length,
    'Invalid API capture expected attempts',
  )
  const plannedCases = new Set(expected.map(({ caseId }) => caseId))
  const candidates = report.attempts.flatMap((row) => {
    const { caseId } = row
    if (caseId && (plannedCases.has(caseId) || row.packets.length > 0)) return [{ row, caseId }]
    check(row.packets.length === 0, 'API capture packet has no native case ID')
    return []
  })
  check(
    nativeProject !== undefined || candidates.every(({ row }) => row.project === ''),
    'Declare nativeProject for named Playwright capture attempts',
  )
  const selected = nativeProject ?? ''
  const foreignAttempts = candidates.flatMap(({ row, caseId }) =>
    row.project === selected
      ? []
      : [
          {
            attempt: { run: report.run, caseId, retry: row.retry, repeat: row.repeat },
            nativeId: row.id,
            nativeProject: row.project,
            nativeStatus: row.status,
          },
        ],
  )
  const records = candidates
    .filter(({ row }) => row.project === selected)
    .map(({ row, caseId }) => normalizeAttempt(report, row, caseId))
  const batch: Batch = { scope, delivery, expected, traces: records.map(({ trace }) => trace) }
  check(isDiagnosticBatch(batch), 'API capture normalization produced an invalid batch')
  return {
    batch,
    attempts: records.map(({ details }) => details),
    foreignAttempts,
    nativeProject: selected,
    promotion: 'manual-review' as const,
  }
}
