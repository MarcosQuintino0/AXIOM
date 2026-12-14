import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import type { ExperimentPlan, ExperimentResult, RunRecord } from '../../contracts/planning.js'
import { requireThat as check } from '../shared/assertions.js'
import { digest } from '../shared/hash.js'

/** Verify a sealed plan or result before reading it. */
export function verified(dir: string, run: RunRecord, type: 'plan'): ExperimentPlan
export function verified(dir: string, run: RunRecord, type: 'result'): ExperimentResult
export function verified(
  dir: string,
  run: RunRecord,
  type: 'plan' | 'result',
): ExperimentPlan | ExperimentResult
export function verified(dir: string, run: RunRecord, type: 'plan' | 'result'): unknown {
  const bytes = readFileSync(join(dir, run.id, type + '.json'))
  check(
    digest(bytes) === (type === 'plan' ? run.planHash : run.resultHash),
    'Evidência alterada: ' + run.id,
  )
  const decoded: unknown = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''))
  return decoded
}
